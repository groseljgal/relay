import { create } from "zustand";

import type { ProjectToolName } from "./components/chat/ProjectLinks.logic";

/**
 * The page for a project's own sites: GitHub, Vercel, Supabase and Figma. It takes the place of the
 * thread, which can come back beside it, and never mixes with the previews in the right panel.
 */
export const useSitesPageStore = create<{
  readonly tool: ProjectToolName | null;
  /** Whether the thread shows beside the site. A site always opens on its own. */
  readonly chat: boolean;
  readonly show: (tool: ProjectToolName | null) => void;
  readonly setChat: (chat: boolean) => void;
}>((set) => ({
  tool: null,
  chat: false,
  show: (tool) => set((state) => ({ tool, chat: tool !== null && state.chat })),
  setChat: (chat) => set({ chat }),
}));
