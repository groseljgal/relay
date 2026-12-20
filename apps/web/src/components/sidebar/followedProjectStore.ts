import { create } from "zustand";

/** The project of the thread the sidebar last moved to. Kept for the run of the app, over remounts. */
export const useFollowedProjectStore = create<{
  readonly projectKey: string | null;
  readonly follow: (projectKey: string) => void;
}>((set) => ({
  projectKey: null,
  follow: (projectKey) => set({ projectKey }),
}));
