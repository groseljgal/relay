import { create } from "zustand";

import type { ProjectToolName } from "./components/chat/ProjectLinks.logic";

/**
 * The panel for a project's own sites: GitHub, Vercel, Supabase and Figma. It has its own pages and
 * its own place, so it never mixes with the previews an agent and you open in the right panel.
 */
export const useSitesPanelStore = create<{
  readonly tool: ProjectToolName | null;
  readonly show: (tool: ProjectToolName | null) => void;
}>((set) => ({ tool: null, show: (tool) => set({ tool }) }));
