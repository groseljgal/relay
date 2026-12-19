import { ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { getTriggerDisplayModelName, type ModelEsque } from "./providerIconUtils";

const CLAUDE = ProviderDriverKind.make("claudeAgent");

const ROW =
  "flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-start text-sm text-foreground outline-none transition-colors duration-quick hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09] disabled:cursor-default disabled:opacity-64 disabled:hover:bg-transparent";

/** Up and Down walk every row and control of the menu. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (!event.currentTarget.contains(event.target as Node)) return;
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [role="switch"], input[type="range"]',
    ),
  ].filter((row) => row.checkVisibility() && !row.closest("[inert]"));
  const at = rows.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement);
  const next = rows[(at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length];
  if (!next) return;
  event.preventDefault();
  event.stopPropagation();
  next.focus();
  next.scrollIntoView({ block: "nearest" });
}

/** The composer's model picker: each agent's current models, then how hard the chosen one thinks. */
export function ComposerModelMenu({
  entries,
  modelsByInstance,
  isSelected,
  onPick,
  onToggle,
  onSetUp,
  getDisabledReason,
  options,
  extras,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly modelsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
  readonly isSelected: (instanceId: ProviderInstanceId, slug: string) => boolean;
  readonly onPick: (instanceId: ProviderInstanceId, slug: string) => void;
  /** Command-click runs the prompt on several models at once. Absent where that is not offered. */
  readonly onToggle: ((instanceId: ProviderInstanceId, slug: string) => void) | undefined;
  readonly onSetUp: ((instanceId: ProviderInstanceId) => void) | undefined;
  readonly getDisabledReason: (instanceId: ProviderInstanceId, slug: string) => string | null;
  /** Effort and speed of the chosen model. */
  readonly options: ReactNode;
  /** What else it offers, or null. */
  readonly extras: ReactNode;
}) {
  const gt = useGT();
  const [moreOpen, setMoreOpen] = useState(false);
  const row = (entry: ProviderInstanceEntry, model: ModelEsque) => {
    const selected = isSelected(entry.instanceId, model.slug);
    const reason = getDisabledReason(entry.instanceId, model.slug);
    return (
      <button
        key={`${entry.instanceId}:${model.slug}`}
        type="button"
        role="menuitemradio"
        aria-checked={selected}
        data-model-row
        disabled={reason !== null}
        aria-description={reason ?? undefined}
        className={ROW}
        onClick={(event) =>
          (onToggle && (event.metaKey || event.ctrlKey) ? onToggle : onPick)(
            entry.instanceId,
            model.slug,
          )
        }
      >
        <span className="min-w-0 flex-1 truncate">
          {getTriggerDisplayModelName(model, entry.driverKind)}
        </span>
        {selected ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
      </button>
    );
  };
  // Claude leads, here as in the limits.
  const groups = [...entries]
    .sort((a, b) => Number(b.driverKind === CLAUDE) - Number(a.driverKind === CLAUDE))
    .map((entry) => {
      const ready = isProviderInstancePickerReady(entry);
      const models = ready ? (modelsByInstance.get(entry.instanceId) ?? []) : [];
      const isCurrent = (model: ModelEsque) =>
        (!model.isLegacy && !model.isUnavailable) || isSelected(entry.instanceId, model.slug);
      return {
        entry,
        ready,
        current: models.filter(isCurrent),
        more: models.filter((model) => !isCurrent(model)),
      };
    });
  const more = groups.flatMap(({ entry, more }) => more.map((model) => ({ entry, model })));
  return (
    <div
      role="menu"
      aria-label={gt`Choose model`}
      data-model-picker-content
      className="flex max-h-(--available-height) w-64 flex-col overflow-y-auto overscroll-contain p-1"
      // Capture, or the effort slider takes Up and Down for itself. Left and Right still move it.
      onKeyDownCapture={moveFocus}
    >
      {groups.map(({ entry, ready, current }) => (
        <div
          key={entry.instanceId}
          role="group"
          aria-label={entry.displayName}
          className="not-first:mt-1.5"
        >
          <h3 className="flex h-8 items-center gap-2 px-2 text-xs font-medium text-muted-foreground">
            <ProviderInstanceIcon
              driverKind={entry.driverKind}
              displayName={entry.displayName}
              iconClassName="size-3.5"
            />
            {entry.displayName}
          </h3>
          {ready ? (
            current.map((model) => row(entry, model))
          ) : (
            <button type="button" className={ROW} onClick={() => onSetUp?.(entry.instanceId)}>
              <span className="min-w-0 flex-1 truncate">
                {gt`Set up ${{ provider: entry.displayName }}`}
              </span>
              <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </button>
          )}
        </div>
      ))}
      {options}
      {more.length > 0 || extras ? (
        <Collapsible open={moreOpen} onOpenChange={setMoreOpen}>
          <CollapsibleTrigger render={<button type="button" className={cn(ROW, "group/more")} />}>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {more.length > 0 ? <T>More models</T> : <T>More options</T>}
            </span>
            <ChevronRightIcon
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground transition-[rotate] duration-glyph ease-out group-aria-expanded/more:rotate-90 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            {more.map(({ entry, model }) => row(entry, model))}
            {extras}
          </CollapsiblePanel>
        </Collapsible>
      ) : null}
    </div>
  );
}
