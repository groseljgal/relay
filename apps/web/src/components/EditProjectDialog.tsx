import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { T, useGT } from "gt-react";
import { useState } from "react";
import { create } from "zustand";

import { useProjectGroupUpdate } from "../hooks/useProjectGroupUpdate";
import { randomUUID } from "../lib/utils";
import { refreshProjectFaviconUrl } from "../state/assets";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { DialogWindow } from "./DialogWindow";
import { ProjectFavicon } from "./ProjectFavicon";
import { projectGroupTitleNeedsUpdate } from "./settings/ProjectSettingsPanel.logic";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";

type Request = { readonly group: SidebarProjectSnapshot; readonly key: string };

const useRequest = create<{ request: Request | null }>(() => ({ request: null }));

export function openEditProjectDialog(group: SidebarProjectSnapshot) {
  useRequest.setState({ request: { group, key: randomUUID() } });
}

export function EditProjectDialogHost() {
  const request = useRequest((state) => state.request);
  if (!request) return null;
  const close = () => {
    if (useRequest.getState().request === request) useRequest.setState({ request: null });
  };
  return (
    <DialogWindow key={request.key} onWindowClosed={close}>
      <EditProjectDialog group={request.group} close={close} />
    </DialogWindow>
  );
}

/** A project's name and picture in Relay. Its folder is never renamed. */
function EditProjectDialog({
  group,
  close,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly close: () => void;
}) {
  const gt = useGT();
  const { updateProjectGroup } = useProjectGroupUpdate();
  const [name, setName] = useState(group.displayName);
  // Undefined keeps the current picture; null goes back to the one found in the folder.
  const [image, setImage] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const title = name.trim();
  const preview = image === undefined ? group : { ...group, faviconPath: image, projectIcon: null };
  const hasOwnImage =
    (preview.faviconPath ?? null) !== null || (preview.projectIcon ?? null) !== null;
  const pickImage = window.desktopBridge?.pickProjectFavicon;

  const save = async () => {
    if (busy || title === "") return;
    const renamed = projectGroupTitleNeedsUpdate(
      group.memberProjects,
      title,
      title !== group.displayName,
    );
    if (!renamed && image === undefined) return close();
    setBusy(true);
    const result = await updateProjectGroup(
      group.memberProjects,
      {
        ...(renamed ? { title } : {}),
        ...(image === undefined ? {} : { faviconPath: image, projectIcon: null }),
      },
      gt`Failed to save project`,
    );
    setBusy(false);
    if (result._tag === "Failure") return;
    if (image !== undefined) {
      for (const member of group.memberProjects) {
        refreshProjectFaviconUrl({
          environmentId: member.environmentId,
          cwd: member.workspaceRoot,
          faviconPath: image,
        });
      }
    }
    close();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>Edit project</T>
            </DialogTitle>
            <DialogDescription>
              <T>Only how it looks in Relay. The folder keeps its name.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex items-center gap-4">
              <ProjectFavicon
                project={preview}
                fallbackProjects={
                  image === undefined ? groupIconFallbacks(group.memberProjects, group) : []
                }
                className="size-14 shrink-0"
              />
              <div className="flex flex-wrap gap-2">
                {pickImage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void pickImage(group.workspaceRoot).then((path) => {
                        if (path) setImage(path);
                      })
                    }
                  >
                    <T>Choose image</T>
                  </Button>
                ) : null}
                {hasOwnImage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setImage(null)}
                  >
                    <T>Use automatic</T>
                  </Button>
                ) : null}
              </div>
            </div>
            <Input
              aria-label={gt`Project name`}
              placeholder={gt`Project name`}
              dir="auto"
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={busy || title === ""}>
              <T>Save</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
