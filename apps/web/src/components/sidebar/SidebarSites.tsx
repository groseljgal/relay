import { useLocation } from "@tanstack/react-router";

import { isElectron } from "../../env";
import { useSitesPageStore } from "../../sitesPageStore";
import { TOOL_ICON } from "../chat/ProjectLinks";
import { PROJECT_TOOL_NAMES } from "../chat/ProjectLinks.logic";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "../ui/sidebar";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";

/** GitHub, Vercel, Supabase and Figma of the project on show. Each opens as the page. */
export function SidebarSites() {
  const { tool: shown, show } = useSitesPageStore();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const navigateToMainApp = useNavigateToMainApp();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  // A browser tab cannot show these sites inside itself.
  if (!isElectron) return null;

  return (
    <SidebarMenu className="mt-1">
      {PROJECT_TOOL_NAMES.map((name) => {
        const Icon = TOOL_ICON[name];
        return (
          <SidebarMenuItem key={name}>
            <SidebarMenuButton
              isActive={name === shown && !isOnUtilityPage}
              onClick={() => {
                if (isMobile) setOpenMobile(false);
                show(name);
                if (isOnUtilityPage) void navigateToMainApp();
              }}
            >
              <Icon aria-hidden />
              <span>{name}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}
