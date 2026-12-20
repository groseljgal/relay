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
import { cn } from "../../lib/utils";
import { ensureLocalApi } from "../../localApi";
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

const FIELD = "[&_textarea]:h-[min(60vh,36rem)] [&_textarea]:resize-none";
const FIELD_NAME = "text-xs font-medium text-muted-foreground";

const asTyped = (text: string) => text.replaceAll("\r\n", "\n");
/** A file kept with Windows line ends stays that way. */
const withLineEndsOf = (base: string, text: string) =>
  base.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text;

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
  /**
   * The edit and the version it was started from, so a save never covers a newer one unseen. Both
   * hold the file's own line ends only in `base`: a text field knows no other than "\n".
   */
  const [draft, setDraft] = useState<{ readonly text: string; readonly base: string } | null>(null);
  const [problem, setProblem] = useState<"conflict" | string | null>(null);
  const [saving, setSaving] = useState(false);
  const contents = saved.data?.contents ?? "";
  const unsaved = draft !== null && draft.text !== asTyped(draft.base);
  const close = async () => {
    const sure =
      !unsaved ||
      (await ensureLocalApi().dialogs.confirm(gt`Discard your changes to ${{ name: file.name }}?`));
    if (sure) onClose();
  };
  const editable = mayWrite && file.writable && saved.data !== null && !saved.data.truncated;

  const save = async (text: string, base: string) => {
    setSaving(true);
    const result = await write({
      environmentId,
      input: {
        cwd,
        path: file.path,
        contents: withLineEndsOf(base, text),
        baseSha256: fileContentSha256(base),
      },
    });
    setSaving(false);
    if (result._tag === "Success") return onClose();
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    if (isWriteError(error) && error.failure === "changed_on_disk") {
      saved.refresh();
      setProblem("conflict");
    } else
      setProblem(
        // The server lists the files anew before it writes, so one it does not know is gone.
        isWriteError(error) && error.failure === "workspace_path_outside_root"
          ? gt`This file is no longer on disk. Copy your text before you close this.`
          : gt`Could not save this file.`,
      );
  };

  return (
    <Dialog open onOpenChange={(next) => !next && void close()}>
      <DialogPopup className={problem === "conflict" ? "max-w-5xl" : "max-w-3xl"}>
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
                  ? gt`This file changed on disk while you were editing it. Compare the two; Keep mine replaces the one on disk.`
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
            <div className={cn(problem === "conflict" && "grid gap-3 sm:grid-cols-2")}>
              {problem === "conflict" ? (
                <label className="flex min-w-0 flex-col gap-1.5">
                  <span className={FIELD_NAME}>
                    <T>On disk now</T>
                  </span>
                  <Textarea
                    className={FIELD}
                    spellCheck={false}
                    readOnly
                    value={saved.isPending ? "" : asTyped(contents)}
                  />
                </label>
              ) : null}
              <label className="flex min-w-0 flex-col gap-1.5">
                {problem === "conflict" ? (
                  <span className={FIELD_NAME}>
                    <T>Yours</T>
                  </span>
                ) : null}
                <Textarea
                  aria-label={problem === "conflict" ? undefined : file.name}
                  className={FIELD}
                  spellCheck={false}
                  readOnly={!editable}
                  value={draft?.text ?? asTyped(contents)}
                  onChange={(event) =>
                    setDraft({ text: event.target.value, base: draft?.base ?? contents })
                  }
                />
              </label>
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={() => void close()}>
            {editable ? <T>Cancel</T> : <T>Close</T>}
          </Button>
          {editable ? (
            <Button
              disabled={saving || !unsaved || problem === "conflict"}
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
