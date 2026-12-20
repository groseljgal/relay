import type { EnvironmentId } from "@t3tools/contracts";
import { useLocation } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PencilIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { useOpenInSystemBrowser } from "../../browser/useOpenInSystemBrowser";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { readLocalApi } from "../../localApi";
import { useSitesPageStore } from "../../sitesPageStore";
import {
  ServiceDialog,
  ServiceIcon,
  type ServicesProject,
  useProjectServices,
} from "../chat/ProjectLinks";
import type { ProjectService } from "../chat/ProjectLinks.logic";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, useSidebarMobile } from "../ui/sidebar";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";

/** What a group of rows is, with what can be added to it. */
export function SidebarGroupLabel({
  children,
  action,
}: {
  readonly children: React.ReactNode;
  readonly action?: React.ReactNode;
}) {
  return (
    <div className="flex h-7 items-center justify-between ps-(--sidebar-row-content-inset) pe-1 text-xs font-medium text-sidebar-muted-foreground">
      <h3 className="truncate">{children}</h3>
      {action}
    </div>
  );
}

/** The project's GitHub, Vercel and the rest. Each opens as the page. */
export function SidebarServices({
  project,
}: {
  readonly project: ServicesProject & {
    readonly environmentId: EnvironmentId;
    readonly displayName: string;
  };
}) {
  const gt = useGT();
  const { service: shown, show } = useSitesPageStore();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const navigateToMainApp = useNavigateToMainApp();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const { key, services, save } = useProjectServices(project.environmentId, project);
  const [editing, setEditing] = useState<ProjectService | "new" | null>(null);
  const openInSystemBrowser = useOpenInSystemBrowser(project.environmentId);
  const openMenu = async (service: ProjectService, event: React.MouseEvent) => {
    const picked = await readLocalApi()
      ?.contextMenu.show(
        [
          { id: "edit", label: gt`Edit name and address`, icon: "pencil" },
          { id: "copy", label: gt`Copy address`, icon: "copy" },
          { id: "browser", label: gt`Open in your browser`, icon: "globe" },
          {
            id: "remove",
            label: gt`Remove`,
            icon: "trash",
            destructive: true,
            separatorBefore: true,
          },
        ] as const,
        { x: event.clientX, y: event.clientY },
        contextMenuSourceOf(event),
      )
      .catch(() => null);
    if (picked === "edit") setEditing(service);
    else if (picked === "copy") void writeTextToClipboard(service.url).catch(() => undefined);
    else if (picked === "browser") void openInSystemBrowser(service.url).catch(() => undefined);
    else if (picked === "remove") save(service, null);
  };

  return (
    <section aria-label={gt`Connected services`}>
      <SidebarGroupLabel
        action={
          <SharedTooltipTrigger
            label={gt`Add a service`}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Add a service`}
                onClick={() => setEditing("new")}
              />
            }
          >
            <PlusIcon aria-hidden />
          </SharedTooltipTrigger>
        }
      >
        <T>Connected services</T>
      </SidebarGroupLabel>
      <ul className="flex flex-col">
        {services.map((service) => (
          <li key={service.id} className="group/service relative">
            <SidebarMenuButton
              isActive={service.id === shown && !isOnUtilityPage}
              onClick={() => {
                if (isMobile) setOpenMobile(false);
                // The open one again goes back to the thread, as does any thread.
                show(service.id === shown && !isOnUtilityPage ? null : service.id);
                if (isOnUtilityPage) void navigateToMainApp();
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                void openMenu(service, event);
              }}
            >
              <ServiceIcon service={service} />
              <span>{service.name}</span>
            </SidebarMenuButton>
            <span className="absolute inset-y-0 end-1 flex items-center opacity-0 focus-within:opacity-100 group-hover/service:opacity-100 pointer-coarse:opacity-100">
              <SharedTooltipTrigger
                label={gt`Change name or address`}
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost-muted"
                    aria-label={gt`Edit ${{ service: service.name }}`}
                    onClick={() => setEditing(service)}
                  />
                }
              >
                <PencilIcon aria-hidden />
              </SharedTooltipTrigger>
            </span>
          </li>
        ))}
      </ul>
      {editing === null ? null : (
        <ServiceDialog
          key={`${key}:${editing === "new" ? "new" : editing.id}`}
          service={editing === "new" ? null : editing}
          projectName={project.isScratch ? null : project.displayName}
          onClose={() => setEditing(null)}
          onSave={(next) => save(editing === "new" ? null : editing, next)}
        />
      )}
    </section>
  );
}
