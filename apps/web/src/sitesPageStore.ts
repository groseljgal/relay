import { create } from "zustand";

/**
 * The page for a project's connected services. It takes the place of the thread, which can come
 * back beside it, and never mixes with the previews in the right panel.
 */
export const useSitesPageStore = create<{
  /** The service on show, by its `ProjectService.id`. */
  readonly service: string | null;
  /** Whether the thread shows beside the service. A service always opens on its own. */
  readonly chat: boolean;
  /** Changing project keeps the service open, on the next project's page. */
  readonly changingProject: boolean;
  readonly show: (service: string | null) => void;
  readonly setChat: (chat: boolean) => void;
  readonly changeProject: (open: () => unknown) => void;
}>((set) => ({
  service: null,
  chat: false,
  changingProject: false,
  show: (service) => set((state) => ({ service, chat: service !== null && state.chat })),
  setChat: (chat) => set({ chat }),
  changeProject: (open) => {
    set({ changingProject: true });
    void Promise.resolve(open()).finally(() => set({ changingProject: false }));
  },
}));
