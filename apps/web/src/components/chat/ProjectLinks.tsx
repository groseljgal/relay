import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { FigmaIcon, FolderIcon, GithubIcon } from "lucide-react";
import { type MouseEvent, useState } from "react";

import { canOpenLinksInApp } from "../../browser/browserLinkTarget";
import { useOpenInSystemBrowser } from "../../browser/useOpenInSystemBrowser";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { readLocalApi } from "../../localApi";
import { rightPanelHostRef, useRightPanelStore } from "../../rightPanelStore";
import { useSitesPanelStore } from "../../sitesPanelStore";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import type { Icon } from "../Icons";
import { ProjectFavicon, type ProjectFaviconProject } from "../ProjectFavicon";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  parseToolUrl,
  type ProjectTool,
  type ProjectToolName,
  projectLinksKey,
  resolveProjectTools,
} from "./ProjectLinks.logic";

export interface ToolsProject {
  readonly workspaceRoot: string;
  readonly repositoryIdentity?: Parameters<typeof resolveProjectTools>[0];
}

export function useProjectTools(environmentId: EnvironmentId, project: ToolsProject) {
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const key = projectLinksKey(project);
  const saved = settings?.projectLinks[key];
  return { key, saved, tools: resolveProjectTools(project.repositoryIdentity, saved) };
}

const outline = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const VercelIcon: Icon = (props) => (
  <svg {...outline} {...props}>
    <path d="M12 4.2 21.2 19.8H2.8z" />
  </svg>
);

const SupabaseIcon: Icon = (props) => (
  <svg {...outline} {...props}>
    <path d="M13 3.2 4 14.4h8v6.4l8-11.2h-7z" />
  </svg>
);

export const TOOL_ICON: Record<ProjectToolName, Icon> = {
  GitHub: GithubIcon,
  Vercel: VercelIcon,
  Supabase: SupabaseIcon,
  Figma: FigmaIcon,
};

/** The project a started thread belongs to, where a new thread has its project picker. */
export function ComposerProjectName({
  project,
}: {
  readonly project: ProjectFaviconProject & { readonly isScratch?: boolean | undefined };
}) {
  return (
    <span className="flex h-6 min-w-0 items-center gap-1.5 px-1.75 text-sm sm:text-xs">
      {project.isScratch ? (
        <FolderIcon aria-hidden className="size-3.5 shrink-0" />
      ) : (
        <ProjectFavicon project={project} className="size-3.5 shrink-0" />
      )}
      <span className="truncate">{project.isScratch ? <T>No project</T> : project.title}</span>
    </span>
  );
}

/** The sites this project lives on, beside its name. Each opens in their own panel. */
export function ProjectLinks({
  threadRef,
  project,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly project: ToolsProject;
}) {
  const gt = useGT();
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save project links",
  });
  const openInSystemBrowser = useOpenInSystemBrowser(threadRef.environmentId);
  const [editing, setEditing] = useState<ProjectTool | null>(null);
  const { key, saved, tools } = useProjectTools(threadRef.environmentId, project);
  const { tool: shown, show } = useSitesPanelStore();

  const openOutside = (tool: ProjectTool) =>
    void openInSystemBrowser(tool.url).catch(() =>
      toastManager.add(
        stackedThreadToast({ type: "error", title: gt`Could not open ${{ site: tool.name }}` }),
      ),
    );
  const open = (tool: ProjectTool) => {
    if (!canOpenLinksInApp(threadRef)) return openOutside(tool);
    if (tool.name === shown) return show(null);
    // One panel beside the chat at a time; the previews keep their tabs for when they return.
    useRightPanelStore.getState().close(rightPanelHostRef(threadRef));
    show(tool.name);
  };
  const showOptions = async (event: MouseEvent<HTMLElement>, tool: ProjectTool) => {
    event.preventDefault();
    const picked = await readLocalApi()?.contextMenu.show(
      [
        { id: "browser", label: gt`Open in your browser`, icon: "globe" },
        { id: "edit", label: gt`Change address`, icon: "pencil" },
      ],
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    if (picked === "browser") openOutside(tool);
    if (picked === "edit") setEditing(tool);
  };

  return (
    <div className="flex shrink-0 items-center gap-0.5 max-sm:hidden">
      {tools.map((tool) => {
        const ToolIcon = TOOL_ICON[tool.name];
        return (
          <SharedTooltipTrigger
            key={tool.name}
            label={tool.name}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-pressed={tool.name === shown}
                data-pressed={tool.name === shown || undefined}
                aria-label={gt`Open ${{ site: tool.name }}`}
                onClick={() => open(tool)}
                onContextMenu={(event) => void showOptions(event, tool)}
              />
            }
          >
            <ToolIcon aria-hidden />
          </SharedTooltipTrigger>
        );
      })}
      {editing ? (
        <ToolAddressDialog
          key={editing.name}
          tool={editing}
          onClose={() => setEditing(null)}
          onSave={(url) => {
            const rest = tools
              .filter(({ name }) => name !== editing.name)
              .flatMap(({ url }) => saved?.filter((link) => link.url === url) ?? []);
            void updateSettings({
              environmentId: threadRef.environmentId,
              input: { patch: { projectLinks: { [key]: [...rest, { url }] } } },
            });
          }}
        />
      ) : null}
    </div>
  );
}

function ToolAddressDialog({
  tool,
  onSave,
  onClose,
}: {
  readonly tool: ProjectTool;
  readonly onSave: (url: string) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(true);
  const [address, setAddress] = useState(tool.url);
  const url = parseToolUrl(tool.name, address);
  const wrongSite = url === null && address.trim() !== "";
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(isOpen) => !isOpen && onClose()}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (url === null) return;
            onSave(url);
            setOpen(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`${{ site: tool.name }} page of this project`}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <Input
              autoFocus
              aria-label={gt`Address`}
              aria-invalid={wrongSite || undefined}
              aria-describedby={wrongSite ? "site-address-hint" : undefined}
              spellCheck={false}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
            />
            <p id="site-address-hint" className="mt-2 min-h-5 text-sm text-muted-foreground">
              {wrongSite ? gt`This has to be an address on ${{ site: tool.name }}.` : null}
            </p>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={url === null}>
              <T>Save</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
