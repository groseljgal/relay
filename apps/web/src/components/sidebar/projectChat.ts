import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  AuthSettingsWriteScope,
  type EnvironmentId,
  type ProjectId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { leadsProject, resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useGT } from "gt-react";
import { useRef } from "react";

import { newThreadId } from "../../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../../providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { readProjects, readThreadShell } from "../../state/entities";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { findProjectLeads, projectLinksKey } from "../chat/ProjectLinks.logic";
import { stackedThreadToast, toastManager } from "../ui/toast";

/**
 * A project's chat: the one thread that leads it. It hands the work to other threads and is opened
 * by the project's name, so no list shows it next to them.
 */
type Thread = Pick<EnvironmentThreadShell, "id" | "environmentId" | "projectId">;
type Project = Parameters<typeof projectLinksKey>[0] & Pick<Thread, "environmentId">;

const projectOf = (thread: Pick<Thread, "environmentId" | "projectId">) =>
  readProjects().find(
    ({ environmentId, id }) => environmentId === thread.environmentId && id === thread.projectId,
  );

const configOf = (environmentId: EnvironmentId) =>
  appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);

const chatsOf = (environmentId: EnvironmentId) =>
  configOf(environmentId)?.settings.projectMasters ?? {};

const memberIds = (project: SidebarProjectSnapshot) =>
  project.memberProjectRefs
    .filter(({ environmentId }) => environmentId === project.environmentId)
    .map(({ projectId }) => projectId);

/** The project's chat among threads that are loaded, or undefined before there is one. */
export const readProjectChat = (project: SidebarProjectSnapshot): ThreadId | undefined =>
  findProjectLeads(chatsOf(project.environmentId), memberIds(project), (id) =>
    readThreadShell({ environmentId: project.environmentId, threadId: id }),
  )[0]?.thread.id;

/** Whether the open thread is its project's chat. */
export function useIsProjectChat(ref: ScopedThreadRef | null): boolean {
  const configs = useAtomValue(environmentServerConfigsAtom);
  const settings = ref === null ? undefined : configs.get(ref.environmentId)?.settings;
  return ref !== null && settings !== undefined && leadsProject(settings, ref.threadId);
}

export function useProjectChat() {
  const gt = useGT();
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save project chat",
  });
  const createThread = useAtomCommand(threadEnvironment.create, { label: "start project chat" });
  // Read by the press itself: a second one can come before anything renders.
  const starting = useRef(new Set<string>());

  /** A project has one chat at most, under whatever key the last one was saved. */
  const save = (
    project: Project,
    projectIds: ReadonlyArray<ProjectId>,
    threadId: ThreadId | null,
  ) => {
    const { environmentId } = project;
    const before = findProjectLeads(chatsOf(environmentId), projectIds, (id) =>
      readThreadShell({ environmentId, threadId: id }),
    );
    return updateSettings({
      environmentId,
      input: {
        patch: {
          projectMasters: {
            ...Object.fromEntries(before.map(({ key }) => [key, null])),
            [projectLinksKey(project)]: threadId,
          },
        },
      },
    });
  };

  return {
    /** Starts a new chat for the project. Null when there is none to show. */
    start: async (project: SidebarProjectSnapshot): Promise<ThreadId | null> => {
      const { environmentId, projectKey } = project;
      if (starting.current.has(projectKey)) return null;
      const config = configOf(environmentId);
      const settings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
      const { settings: own } = resolveProjectSettings(settings, project.id, project);
      const modelSelection =
        own.defaultModelSelection ??
        resolveProjectDefaultProviderModelSelection(config?.providers ?? [], settings, project.id);
      if (!modelSelection) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`This project's chat has no model to run on`,
            description: gt`Sign in to Claude or Codex under Settings, Providers.`,
          }),
        );
        return null;
      }
      starting.current.add(projectKey);
      const previous = readProjectChat(project) ?? null;
      const threadId = newThreadId();
      // Saved first, so its very first run already knows that it leads.
      const saved = await save(project, memberIds(project), threadId);
      const created =
        saved._tag === "Success"
          ? await createThread({
              environmentId,
              input: {
                threadId,
                projectId: project.id,
                title: gt`Project chat`,
                modelSelection,
                runtimeMode: own.defaultRuntimeMode,
                interactionMode: "default",
                branch: null,
                worktreePath: null,
              },
            })
          : saved;
      starting.current.delete(projectKey);
      if (created._tag === "Success") return threadId;
      // The one before keeps its place when a new one did not come to be.
      if (saved._tag === "Success") void save(project, memberIds(project), previous);
      return null;
    },
    release: (project: SidebarProjectSnapshot) => void save(project, memberIds(project), null),
    /**
     * Whether the thread is its project's chat. Undefined where this client may not change that,
     * and for a thread without a project, which has nothing to lead.
     */
    leads: ({ environmentId, id, projectId }: Thread) =>
      readEnvironmentScope(environmentId, AuthSettingsWriteScope) &&
      !projectOf({ environmentId, projectId })?.isScratch
        ? Object.values(chatsOf(environmentId)).includes(id)
        : undefined,
    toggle: (thread: Thread) => {
      const project = projectOf(thread);
      if (!project) return;
      const leading = Object.values(chatsOf(thread.environmentId)).includes(thread.id);
      void save(project, [project.id], leading ? null : thread.id);
    },
  };
}
