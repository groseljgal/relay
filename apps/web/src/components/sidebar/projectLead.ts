import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { AuthSettingsWriteScope, type ProjectId, type ThreadId } from "@t3tools/contracts";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readProjects, readThreadShell } from "../../state/entities";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { findProjectLeads, projectLinksKey } from "../chat/ProjectLinks.logic";

type Thread = Pick<EnvironmentThreadShell, "id" | "environmentId" | "projectId">;

const projectOf = (thread: Pick<Thread, "environmentId" | "projectId">) =>
  readProjects().find(
    ({ environmentId, id }) => environmentId === thread.environmentId && id === thread.projectId,
  );

/** Hands the lead of a project to a thread, or takes it away. A project has one at most. */
export function useProjectLead() {
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save project orchestrator",
  });
  const leadsIn = (environmentId: Thread["environmentId"]): Readonly<Record<string, ThreadId>> =>
    appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId)?.settings.projectMasters ??
    {};
  const setLead = (
    project: Parameters<typeof projectLinksKey>[0] & Pick<Thread, "environmentId">,
    projectIds: ReadonlyArray<ProjectId>,
    threadId: ThreadId | null,
  ) => {
    const { environmentId } = project;
    const before = findProjectLeads(leadsIn(environmentId), projectIds, (id) =>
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
    setLead,
    /**
     * Whether the thread leads its project. Undefined where this client may not change that, and
     * for a thread without a project, which has nothing to lead.
     */
    leads: ({ environmentId, id, projectId }: Thread) =>
      readEnvironmentScope(environmentId, AuthSettingsWriteScope) &&
      !projectOf({ environmentId, projectId })?.isScratch
        ? Object.values(leadsIn(environmentId)).includes(id)
        : undefined,
    toggleLead: (thread: Thread) => {
      const project = projectOf(thread);
      if (!project) return;
      const leading = Object.values(leadsIn(thread.environmentId)).includes(thread.id);
      void setLead(project, [project.id], leading ? null : thread.id);
    },
  };
}
