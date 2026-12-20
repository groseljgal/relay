import type { CodeReview, OrchestrationV2TurnItem } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { codeReviewOfTurn } from "./codeReview.ts";

const item = (fields: object) => fields as OrchestrationV2TurnItem;
const review = (text: string): CodeReview => ({ format: "findings", findings: [], text });

it("takes the last report, and says when a review came back as prose only", () => {
  const asked = item({ type: "user_message", text: "/code-review high" });
  const answer = item({ type: "assistant_message", text: "Looks fine.", streaming: false });
  const report = (text: string) => item({ type: "dynamic_tool", codeReview: review(text) });

  expect(codeReviewOfTurn([asked, report("first"), report("after fixes"), answer])).toEqual(
    review("after fixes"),
  );
  expect(codeReviewOfTurn([asked, answer])).toEqual({
    format: "text",
    findings: [],
    text: "Looks fine.",
  });
  expect(codeReviewOfTurn([item({ type: "user_message", text: "hello" }), answer])).toBeNull();
});
