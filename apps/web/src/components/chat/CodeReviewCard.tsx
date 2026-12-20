import type { CodeReviewFinding, ScopedThreadRef } from "@t3tools/contracts";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";

const SEVERITY = {
  critical: { label: msg("Critical"), dot: "bg-error" },
  high: { label: msg("High"), dot: "bg-error" },
  medium: { label: msg("Medium"), dot: "bg-warning" },
  low: { label: msg("Low"), dot: "bg-muted-foreground" },
} as const;

const placeOf = ({ file, line }: CodeReviewFinding) => (line === null ? file : `${file}:${line}`);

/** What a code review found, each finding with its place and, opened, the reason and a fix. */
export function CodeReviewCard({
  findings,
  threadRef,
  cwd,
}: {
  readonly findings: ReadonlyArray<CodeReviewFinding>;
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const open = findings.filter(({ outcome }) => outcome === undefined || outcome === "skipped");

  const askToFix = (picked: ReadonlyArray<CodeReviewFinding>) => {
    if (threadRef === null) return;
    const store = useComposerDraftStore.getState();
    const draft = store.getComposerDraft(threadRef)?.prompt.trim();
    const request = [
      picked.length === 1 ? "Fix this finding of the review:" : "Fix these findings of the review:",
      ...picked.map((finding, index) => `${index + 1}. ${placeOf(finding)}: ${finding.summary}`),
    ].join("\n");
    store.setPrompt(threadRef, draft ? `${draft}\n\n${request}` : request);
    document.querySelector<HTMLElement>("[data-testid=composer-editor]")?.focus();
  };

  return (
    <section aria-label={gt`Code review`} data-code-review="" className="rounded-2xl bg-card p-1.5">
      <header className="flex h-9 items-center justify-between gap-3 ps-3 pe-1">
        <h3 className="text-sm font-medium">
          {gt`${plural(
            { count: findings.length },
            {
              one: part`${{ count: findings.length }} finding`,
              other: part`${{ count: findings.length }} findings`,
            },
          )}`}
        </h3>
        {threadRef !== null && open.length > 0 ? (
          <Button size="sm" variant="outline" onClick={() => askToFix(open)}>
            {open.length === 1 ? <T>Fix it</T> : <T>Fix all</T>}
          </Button>
        ) : null}
      </header>
      <ul>
        {findings.map((finding) => {
          const severity = finding.severity ? SEVERITY[finding.severity] : null;
          const place = placeOf(finding);
          return (
            <li key={`${place} ${finding.summary}`}>
              <CodeReviewFindingRow
                finding={finding}
                dot={severity?.dot ?? "bg-muted-foreground"}
                label={severity ? m(severity.label) : null}
              >
                <ChatMarkdown
                  text={[
                    finding.explanation,
                    finding.suggestion === null ? "" : `\`\`\`\n${finding.suggestion}\n\`\`\``,
                    `[${place}](${place})`,
                  ]
                    .filter(Boolean)
                    .join("\n\n")}
                  cwd={cwd}
                  {...(threadRef ? { threadRef } : {})}
                />
                {threadRef !== null && open.includes(finding) && open.length > 1 ? (
                  <Button
                    className="mt-3"
                    size="sm"
                    variant="outline"
                    onClick={() => askToFix([finding])}
                  >
                    <T>Fix this one</T>
                  </Button>
                ) : null}
              </CodeReviewFindingRow>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CodeReviewFindingRow({
  finding,
  dot,
  label,
  children,
}: {
  readonly finding: CodeReviewFinding;
  readonly dot: string;
  readonly label: string | null;
  readonly children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const done = finding.outcome === "fixed" || finding.outcome === "no_change_needed";
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex min-h-9 w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-left text-sm outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", dot)} />
        {label ? <span className="sr-only">{label}</span> : null}
        <span
          className={cn(
            "min-w-0 flex-1",
            !open && "truncate",
            done && "text-muted-foreground line-through",
          )}
        >
          {finding.summary}
        </span>
        <span className="max-w-[40%] shrink-0 truncate font-mono text-xs text-muted-foreground">
          {placeOf({ ...finding, file: finding.file.slice(finding.file.lastIndexOf("/") + 1) })}
        </span>
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
            open && "rotate-90",
          )}
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="ps-7 pe-3 pt-1 pb-4 text-sm">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
