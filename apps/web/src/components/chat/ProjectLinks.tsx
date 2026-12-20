import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { FigmaIcon, FolderIcon, GithubIcon } from "lucide-react";
import { useState } from "react";
import { serverEnvironment } from "../../state/server";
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
import {
  parseToolUrl,
  type ProjectTool,
  type ProjectToolName,
  projectLinksKey,
  resolveProjectTools,
} from "./ProjectLinks.logic";

export interface ToolsProject {
  readonly workspaceRoot: string;
  readonly isScratch?: boolean | undefined;
  readonly repositoryIdentity?: Parameters<typeof resolveProjectTools>[0];
}

export function useProjectTools(environmentId: EnvironmentId, project: ToolsProject) {
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  // Every thread without a project has its own folder; they share one set of addresses.
  const key = project.isScratch ? "no-project" : projectLinksKey(project);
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
        <FolderIcon aria-hidden className="size-4 shrink-0" />
      ) : (
        <ProjectFavicon project={project} className="size-4 shrink-0" />
      )}
      <span data-composer-label className="truncate">
        {project.isScratch ? <T>No project</T> : project.title}
      </span>
    </span>
  );
}

/** Sets which page of a site belongs to the project. Starts from the page now open. */
export function ToolAddressDialog({
  tool,
  inProject,
  onSave,
  onClose,
}: {
  readonly tool: ProjectTool;
  readonly inProject: boolean;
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
            <DialogTitle>
              {inProject ? gt`${{ site: tool.name }} page of this project` : tool.name}
            </DialogTitle>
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
