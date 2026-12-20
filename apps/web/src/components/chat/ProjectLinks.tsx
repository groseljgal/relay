import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { faviconUrlForOrigin } from "@t3tools/shared/favicon";
import { T, useGT } from "gt-react";
import { FigmaIcon, MessageSquareDashedIcon, GithubIcon, GlobeIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "../../lib/utils";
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
import {
  type KnownService,
  parseLinkUrl,
  type ProjectService,
  projectLinksKey,
  resolveProjectServices,
  saveProjectService,
} from "./ProjectLinks.logic";

export interface ServicesProject {
  readonly workspaceRoot: string;
  readonly isScratch?: boolean | undefined;
  readonly repositoryIdentity?: Parameters<typeof resolveProjectServices>[0];
}

export function useProjectServices(environmentId: EnvironmentId, project: ServicesProject) {
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save project links",
  });
  // Every thread without a project has its own folder; they share one set of addresses.
  const key = project.isScratch ? "no-project" : projectLinksKey(project);
  // Saved under the folder until it got a remote, and then the key became the repository.
  const saved = settings?.projectLinks[key] ?? settings?.projectLinks[project.workspaceRoot];
  return {
    key,
    services: resolveProjectServices(project.repositoryIdentity, saved),
    /** Adds with no `service`, takes off with no `next`. */
    save: (service: ProjectService | null, next: { name: string; url: string } | null) =>
      void updateSettings({
        environmentId,
        input: { patch: { projectLinks: { [key]: saveProjectService(saved, service, next) } } },
      }),
  };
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

const KNOWN_ICON: Record<KnownService, Icon> = {
  GitHub: GithubIcon,
  Vercel: VercelIcon,
  Supabase: SupabaseIcon,
  Figma: FigmaIcon,
};

/** The service's own mark; for one the user added, the icon its site serves. */
export function ServiceIcon({
  service,
  className,
}: {
  readonly service: Pick<ProjectService, "known" | "url">;
  readonly className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (service.known) {
    const Known = KNOWN_ICON[service.known];
    return <Known aria-hidden className={cn("size-4 shrink-0", className)} />;
  }
  const favicon = URL.canParse(service.url) ? faviconUrlForOrigin(service.url) : null;
  return favicon === null || favicon === failed ? (
    <GlobeIcon aria-hidden className={cn("size-4 shrink-0", className)} />
  ) : (
    <img
      alt=""
      src={favicon}
      className="size-4 shrink-0 rounded-sm"
      onError={() => setFailed(favicon)}
    />
  );
}

/** The project a started thread belongs to, where a new thread has its project picker. */
export function ComposerProjectName({
  project,
}: {
  readonly project: ProjectFaviconProject & { readonly isScratch?: boolean | undefined };
}) {
  return (
    <span className="flex h-6 min-w-0 items-center gap-1.5 px-1.75 text-sm sm:text-xs">
      {project.isScratch ? (
        <MessageSquareDashedIcon aria-hidden className="size-4 shrink-0" />
      ) : (
        <ProjectFavicon project={project} className="size-4 shrink-0" />
      )}
      <span data-composer-label className="truncate">
        {project.isScratch ? <T>No project</T> : project.title}
      </span>
    </span>
  );
}

/** Adds a service to the project, or changes the name and the page of one it has. */
export function ServiceDialog({
  service,
  projectName,
  onSave,
  onClose,
}: {
  readonly service: ProjectService | null;
  /** Null without a project. */
  readonly projectName: string | null;
  readonly onSave: (next: { name: string; url: string } | null) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(true);
  const [name, setName] = useState(service?.name ?? "");
  const [address, setAddress] = useState(service?.url ?? "");
  const url = parseLinkUrl(address);
  const incomplete = url === null && address.trim() !== "";
  const finish = (next: { name: string; url: string } | null) => {
    onSave(next);
    setOpen(false);
  };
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
            if (url !== null)
              finish({ name: name.trim() || new URL(url).hostname.replace(/^www\./, ""), url });
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {service === null
                ? projectName === null
                  ? gt`Add a service`
                  : gt`Add a service to ${{ project: projectName }}`
                : projectName === null
                  ? service.name
                  : gt`${{ service: service.name }} of ${{ project: projectName }}`}
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <T>Name</T>
              <Input
                autoFocus={service === null}
                value={name}
                placeholder={gt`Linear`}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <T>Address</T>
              <Input
                autoFocus={service !== null}
                aria-invalid={incomplete || undefined}
                aria-describedby={incomplete ? "service-address-hint" : undefined}
                spellCheck={false}
                value={address}
                placeholder="linear.app/team"
                onChange={(event) => setAddress(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            {incomplete ? (
              <p id="service-address-hint" className="text-sm text-muted-foreground">
                <T>This is not a web address yet.</T>
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            {service === null ? null : (
              <Button
                type="button"
                variant="ghost-destructive"
                className="sm:me-auto"
                onClick={() => finish(null)}
              >
                <T>Remove</T>
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={url === null}>
              {service === null ? <T>Add</T> : <T>Save</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
