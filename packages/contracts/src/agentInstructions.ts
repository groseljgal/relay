import * as Schema from "effect/Schema";

import { NonBlankString, NonNegativeInt } from "./baseSchemas.ts";
import { ProjectFileSha256 } from "./project.ts";

/** A file that tells agents how to work in a project. `projects.readFile` reads its `path`. */
export const AgentInstructionFile = Schema.Struct({
  path: Schema.String,
  /** The path below its place, with `/`: "CLAUDE.md", "apps/web/AGENTS.md", "MEMORY.md". */
  name: Schema.String,
  /**
   * "user": for every project of this account. "project": at the project's root. "folder": below
   * it, for work in that folder. "memory": Claude's own notes on the project's repository.
   */
  scope: Schema.Literals(["user", "project", "folder", "memory"]),
  byteLength: NonNegativeInt,
  modifiedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** False when a link leads out of the place the file belongs to. Such a file can only be read. */
  writable: Schema.Boolean,
});
export type AgentInstructionFile = typeof AgentInstructionFile.Type;

export const AgentInstructionsListInput = Schema.Struct({ cwd: NonBlankString });
export type AgentInstructionsListInput = typeof AgentInstructionsListInput.Type;

export const AgentInstructionsListResult = Schema.Struct({
  files: Schema.Array(AgentInstructionFile),
  /** More files exist than one listing holds. */
  truncated: Schema.Boolean,
});
export type AgentInstructionsListResult = typeof AgentInstructionsListResult.Type;

export const AgentInstructionsWriteInput = Schema.Struct({
  cwd: NonBlankString,
  /** `path` of a writable file from the listing for the same `cwd`. */
  path: NonBlankString,
  contents: Schema.String,
  /** The version the new contents build on; another one on disk fails with `changed_on_disk`. */
  baseSha256: ProjectFileSha256,
});
export type AgentInstructionsWriteInput = typeof AgentInstructionsWriteInput.Type;
