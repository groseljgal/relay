import {
  CLAUDE_LAUNCH_FILE_NAME,
  T3_PROJECT_FILE_NAME,
  type EnvironmentId,
  type OfferedProjectScript,
  type T3ProjectFile,
  type T3ProjectFileScript,
} from "@t3tools/contracts";
import { claudeLaunchScripts, offeredProjectScripts } from "@t3tools/shared/claudeLaunchFile";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<T3ProjectFileScript> = [];

export interface T3ProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: T3ProjectFile | null;
  scripts: ReadonlyArray<T3ProjectFileScript>;
  /** `scripts` and the dev servers in `.claude/launch.json`, each with the file it comes from. */
  offeredScripts: ReadonlyArray<OfferedProjectScript>;
  refresh: () => void;
}

export function useT3ProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): T3ProjectFileState {
  const query = useProjectFileQuery(environmentId, cwd ?? "", T3_PROJECT_FILE_NAME, cwd !== null);
  const launchQuery = useProjectFileQuery(
    environmentId,
    cwd ?? "",
    CLAUDE_LAUNCH_FILE_NAME,
    cwd !== null,
  );
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const file = contents === null ? null : parseT3ProjectFile(contents);
  const scripts = file?.scripts ?? NO_SCRIPTS;
  const launchFile = launchQuery.data;
  return {
    status:
      contents === null
        ? query.isPending
          ? "loading"
          : "missing"
        : file === null
          ? "invalid"
          : "valid",
    file,
    scripts,
    offeredScripts: offeredProjectScripts(
      scripts,
      launchFile && !launchFile.truncated ? claudeLaunchScripts(launchFile.contents) : NO_SCRIPTS,
    ),
    refresh: () => {
      query.refresh();
      launchQuery.refresh();
    },
  };
}
