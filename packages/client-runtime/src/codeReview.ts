import type { CodeReview, OrchestrationV2TurnItem } from "@t3tools/contracts";

/**
 * The review a turn produced, or null when the turn was none. Takes the turn's items in order. The
 * last report counts, since an agent reports again after fixing. A review that came back as prose
 * only has `format: "text"`.
 */
export function codeReviewOfTurn(items: ReadonlyArray<OrchestrationV2TurnItem>): CodeReview | null {
  const reported = items.findLast(
    (item) => item.type === "dynamic_tool" && item.codeReview !== undefined,
  );
  if (reported?.type === "dynamic_tool" && reported.codeReview !== undefined) {
    return reported.codeReview;
  }
  const asked = items.some(
    (item) => item.type === "user_message" && /^\/(?:code-)?review(?:\s|$)/u.test(item.text.trim()),
  );
  const answer = asked
    ? items.findLast(
        (item) => item.type === "assistant_message" && !item.streaming && item.text.trim() !== "",
      )
    : undefined;
  return answer?.type === "assistant_message"
    ? { format: "text", findings: [], text: answer.text }
    : null;
}
