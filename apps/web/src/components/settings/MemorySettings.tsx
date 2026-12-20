import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type AgentInstructionFile,
  type EnvironmentId,
  ProjectWriteFileError,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { formatBytes } from "../../lib/formatBytes";
import { useEnvironmentQuery } from "../../state/query";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { fileContentSha256 } from "../files/fileContentRevision";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { Alert, AlertAction, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Textarea } from "../ui/textarea";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const isWriteError = Schema.is(ProjectWriteFileError);

interface Place {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
}

/** What Claude and Codex are told before they start, and what Claude wrote down for itself. */
export function MemorySettingsPanel() {
  const gt = useGT();
  const { search, groups } = useSettingsScope();
  const chosen = groups.find(({ projectKey }) => projectKey === search.project);
  // Without a project only the account's own files are shown, and any project lists those.
  const project = chosen ?? groups[0];
  const place: Place | null = project
    ? { environmentId: project.environmentId, cwd: project.workspaceRoot }
    : null;
  const [open, setOpen] = useState<AgentInstructionFile | null>(null);
  const list = useEnvironmentQuery(
    place === null
      ? null
      : projectEnvironment.agentInstructions({
          environmentId: place.environmentId,
          input: { cwd: place.cwd },
        }),
  );
  const files = (...scopes: ReadonlyArray<AgentInstructionFile["scope"]>) =>
    (list.data?.files ?? []).filter(({ scope }) => scopes.includes(scope));
  const rows = (shown: ReadonlyArray<AgentInstructionFile>, empty: string) =>
    shown.length === 0 ? (
      <p className="px-3 py-4 text-sm text-muted-foreground sm:px-4">
        {list.error ?? (list.isPending ? gt`Loading…` : empty)}
      </p>
    ) : (
      shown.map((file) => (
        <SettingsRow
          key={file.path}
          title={file.name}
          description={
            <>
              {formatBytes(file.byteLength)}
              {file.modifiedAt ? (
                <>
                  {" · "}
                  <RelativeTimeLabel timestamp={DateTime.formatIso(file.modifiedAt)} />
                </>
              ) : null}
            </>
          }
          control={
            <Button size="sm" variant="outline" onClick={() => setOpen(file)}>
              <T>Open</T>
            </Button>
          }
        />
      ))
    );

  return (
    <SettingsPageContainer>
      <SettingsSection
        id="memory-account"
        title={gt`Every project`}
        description={gt`Claude and Codex read these before they start, wherever they work.`}
      >
        {rows(files("user"), gt`No instructions for every project yet.`)}
      </SettingsSection>
      {chosen ? (
        <>
          <SettingsSection
            id="memory-project"
            title={chosen.displayName}
            description={gt`Instructions kept with the project and its folders.`}
          >
            {rows(files("project", "folder"), gt`This project has no CLAUDE.md or AGENTS.md.`)}
          </SettingsSection>
          <SettingsSection
            id="memory-claude"
            title={gt`Remembered by Claude`}
            description={gt`Notes Claude wrote for itself while working on this project.`}
          >
            {rows(files("memory"), gt`Claude has not written anything down here.`)}
          </SettingsSection>
        </>
      ) : (
        <p className="px-3 text-sm text-muted-foreground sm:px-4">
          <T>Choose a project at the top to see its instructions and what Claude remembers.</T>
        </p>
      )}
      {open && place ? (
        <InstructionFileDialog
          key={open.path}
          file={open}
          place={place}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </SettingsPageContainer>
  );
}

function InstructionFileDialog({
  file,
  place,
  onClose,
}: {
  readonly file: AgentInstructionFile;
  readonly place: Place;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { environmentId, cwd } = place;
  const saved = useEnvironmentQuery(
    projectEnvironment.readFile({ environmentId, input: { cwd, relativePath: file.path } }),
  );
  const write = useAtomCommand(projectEnvironment.writeAgentInstructions, { reportFailure: false });
  const mayWrite = useAtomValue(
    projectEnvironment.writeAgentInstructions.permissionAtom(environmentId),
  );
  /** The edit and the version it was started from, so a save never covers a newer one unseen. */
  const [draft, setDraft] = useState<{ readonly text: string; readonly base: string } | null>(null);
  const [problem, setProblem] = useState<"conflict" | string | null>(null);
  const [saving, setSaving] = useState(false);
  const contents = saved.data?.contents ?? "";
  const editable = mayWrite && file.writable && saved.data !== null && !saved.data.truncated;

  const save = async (text: string, base: string) => {
    setSaving(true);
    const result = await write({
      environmentId,
      input: { cwd, path: file.path, contents: text, baseSha256: fileContentSha256(base) },
    });
    setSaving(false);
    if (result._tag === "Success") return onClose();
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    if (isWriteError(error) && error.failure === "changed_on_disk") {
      saved.refresh();
      setProblem("conflict");
    } else setProblem(gt`Could not save this file.`);
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogPopup className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{file.name}</DialogTitle>
          <DialogDescription>
            <span className="block truncate">{file.path}</span>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {problem === null ? null : (
            <Alert size="compact" role="status">
              <AlertDescription>
                {problem === "conflict"
                  ? gt`This file changed on disk while you were editing it. Your edits are not saved yet.`
                  : problem}
              </AlertDescription>
              {problem === "conflict" && draft ? (
                <AlertAction>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setDraft(null);
                      setProblem(null);
                    }}
                  >
                    <T>Load from disk</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={saved.isPending}
                    onClick={() => void save(draft.text, contents)}
                  >
                    <T>Keep mine</T>
                  </Button>
                </AlertAction>
              ) : null}
            </Alert>
          )}
          {saved.error ? (
            <p className="text-sm text-destructive-foreground">{saved.error}</p>
          ) : (
            <Textarea
              aria-label={file.name}
              className="[&_textarea]:h-[min(60vh,36rem)] [&_textarea]:resize-none"
              spellCheck={false}
              readOnly={!editable}
              value={draft?.text ?? contents}
              onChange={(event) =>
                setDraft({ text: event.target.value, base: draft?.base ?? contents })
              }
            />
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {editable ? <T>Cancel</T> : <T>Close</T>}
          </Button>
          {editable ? (
            <Button
              disabled={saving || draft === null || draft.text === draft.base}
              onClick={() => draft && void save(draft.text, draft.base)}
            >
              <T>Save</T>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
