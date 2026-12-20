import { ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import type { KeyboardEvent } from "react";

import { cn } from "../../lib/utils";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { getTriggerDisplayModelName, type ModelEsque } from "./providerIconUtils";

const CLAUDE = ProviderDriverKind.make("claudeAgent");

const ROW =
  "flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-start text-sm text-foreground outline-none transition-colors duration-quick hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09] disabled:cursor-default disabled:opacity-64 disabled:hover:bg-transparent";

/** As wide as the agent's mark, so its models start under its name. */
const UNDER_THE_NAME = <span aria-hidden className="size-4 shrink-0" />;
const CHEVRON =
  "size-4 shrink-0 text-muted-foreground transition-[rotate] duration-glyph ease-out motion-reduce:transition-none";

/** Up and Down walk every row of the menu. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (!event.currentTarget.contains(event.target as Node)) return;
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled)"),
  ].filter((row) => row.checkVisibility() && !row.closest("[inert]"));
  const at = rows.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement);
  const next = rows[(at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length];
  if (!next) return;
  event.preventDefault();
  event.stopPropagation();
  next.focus();
  next.scrollIntoView({ block: "nearest" });
}

/** The composer's model picker: every agent in a fold of its own, the one in use open. */
export function ComposerModelMenu({
  entries,
  modelsByInstance,
  isSelected,
  onPick,
  onToggle,
  onSetUp,
  getDisabledReason,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly modelsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
  readonly isSelected: (instanceId: ProviderInstanceId, slug: string) => boolean;
  readonly onPick: (instanceId: ProviderInstanceId, slug: string) => void;
  /** Command-click runs the prompt on several models at once. Absent where that is not offered. */
  readonly onToggle: ((instanceId: ProviderInstanceId, slug: string) => void) | undefined;
  readonly onSetUp: ((instanceId: ProviderInstanceId) => void) | undefined;
  readonly getDisabledReason: (instanceId: ProviderInstanceId, slug: string) => string | null;
}) {
  const gt = useGT();
  const row = (entry: ProviderInstanceEntry, model: ModelEsque) => {
    const selected = isSelected(entry.instanceId, model.slug);
    const reason = getDisabledReason(entry.instanceId, model.slug);
    return (
      <button
        key={model.slug}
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
        {UNDER_THE_NAME}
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
        inUse: models.some((model) => isSelected(entry.instanceId, model.slug)),
        current: models.filter(isCurrent),
        more: models.filter((model) => !isCurrent(model)),
      };
    });
  return (
    <div
      role="menu"
      aria-label={gt`Choose model`}
      data-model-picker-content
      className="popup-scroll flex max-h-(--available-height) w-60 flex-col py-1 ps-1 pe-0"
      onKeyDown={moveFocus}
    >
      {groups.map(({ entry, ready, inUse, current, more }) => {
        const mark = (
          <ProviderInstanceIcon
            driverKind={entry.driverKind}
            displayName={entry.displayName}
            iconClassName="size-4"
          />
        );
        if (!ready)
          return (
            <button
              key={entry.instanceId}
              type="button"
              className={ROW}
              onClick={() => onSetUp?.(entry.instanceId)}
            >
              {mark}
              <span className="min-w-0 flex-1 truncate">
                {gt`Set up ${{ provider: entry.displayName }}`}
              </span>
              <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </button>
          );
        return (
          <Collapsible key={entry.instanceId} defaultOpen={inUse || groups.length === 1}>
            <CollapsibleTrigger
              render={
                <button type="button" className={cn(ROW, "group/agent")} data-model-agent="" />
              }
            >
              {mark}
              <span className="min-w-0 flex-1 truncate font-medium">{entry.displayName}</span>
              <ChevronRightIcon
                aria-hidden
                className={cn(CHEVRON, "group-aria-expanded/agent:rotate-90")}
              />
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <div role="group" aria-label={entry.displayName}>
                {current.map((model) => row(entry, model))}
                {more.length > 0 ? (
                  <Collapsible>
                    <CollapsibleTrigger
                      render={<button type="button" className={cn(ROW, "group/more")} />}
                    >
                      {UNDER_THE_NAME}
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        <T>More models</T>
                      </span>
                      <ChevronRightIcon
                        aria-hidden
                        className={cn(CHEVRON, "group-aria-expanded/more:rotate-90")}
                      />
                    </CollapsibleTrigger>
                    <CollapsiblePanel>{more.map((model) => row(entry, model))}</CollapsiblePanel>
                  </Collapsible>
                ) : null}
              </div>
            </CollapsiblePanel>
          </Collapsible>
        );
      })}
    </div>
  );
}
