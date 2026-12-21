import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { LEAD_THREAD_TAG, otherLeadThreads } from "./threadLead";

const thread = (
  environment: string,
  project: string,
  id: string,
  tags?: ReadonlyArray<string>,
) => ({
  environmentId: EnvironmentId.make(environment),
  projectId: ProjectId.make(project),
  id: ThreadId.make(id),
  ...(tags ? { tags } : {}),
});

describe("otherLeadThreads", () => {
  it("takes the mark only from the lead of the same project on the same machine", () => {
    const target = thread("local", "relay", "new");
    const threads = [
      target,
      thread("local", "relay", "old", [LEAD_THREAD_TAG, "keep"]),
      thread("local", "relay", "plain", ["keep"]),
      thread("local", "docs", "other-project", [LEAD_THREAD_TAG]),
      thread("remote", "relay", "other-machine", [LEAD_THREAD_TAG]),
    ];

    expect(otherLeadThreads(threads, target)).toEqual([
      { environmentId: EnvironmentId.make("local"), threadId: ThreadId.make("old") },
    ]);
  });

  it("leaves the target alone when it already leads", () => {
    const target = thread("local", "relay", "lead", [LEAD_THREAD_TAG]);
    expect(otherLeadThreads([target], target)).toEqual([]);
  });
});
