import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { T3_PROJECT_FILE_NAME, type T3ProjectFileScript } from "./t3ProjectFile.ts";

/** Where Claude Code's desktop app keeps a project's dev servers. T3 Code reads it, never writes it. */
export const CLAUDE_LAUNCH_FILE_NAME = ".claude/launch.json";

export const ClaudeLaunchConfiguration = Schema.Struct({
  name: TrimmedNonEmptyString,
  runtimeExecutable: Schema.optionalKey(TrimmedNonEmptyString),
  runtimeArgs: Schema.optionalKey(Schema.Array(Schema.String)),
  /** A script for `node`, used when there is no `runtimeExecutable`. */
  program: Schema.optionalKey(TrimmedNonEmptyString),
  args: Schema.optionalKey(Schema.Array(Schema.String)),
  port: Schema.optionalKey(Schema.Int),
  url: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** Relative to the project root; may start with `${workspaceFolder}`. */
  cwd: Schema.optionalKey(Schema.String),
});
export type ClaudeLaunchConfiguration = typeof ClaudeLaunchConfiguration.Type;

/** Entries decode one by one, so one T3 Code cannot read does not hide the others. */
export const ClaudeLaunchFile = Schema.Struct({ configurations: Schema.Array(Schema.Unknown) });

/** An action a checkout offers for import, with the file that declares it. */
export type OfferedProjectScript = T3ProjectFileScript & {
  readonly source: typeof T3_PROJECT_FILE_NAME | typeof CLAUDE_LAUNCH_FILE_NAME;
};
