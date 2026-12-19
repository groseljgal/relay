import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProviderDriverKind } from "@t3tools/contracts";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { Fragment, use } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { providerClients } from "../settings/providerDriverMeta";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { HiddenThreadContext } from "./backgroundThread";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ShelfStat, shelfStatClassName, StatRing } from "./ShelfStat";
import { limitTone, openUsageLimits, UsageAccessRow, type UsageTone } from "./ThreadDetailsUsage";
import { useComposerMenuState } from "./useComposerMenuState";
import { type PlanLimits, planLimits, usedPercent } from "./weeklyLimits.logic";

/** The week of the agent in use. It opens both plans, per model where that differs. */
export function ComposerWeeklyLimits({
  environmentId,
  driver,
}: {
  readonly environmentId: EnvironmentId;
  readonly driver: ProviderDriverKind | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [open, setOpen] = useComposerMenuState(use(HiddenThreadContext));
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const plans = planLimits(providers);
  const current = plans.find((plan) => plan.driver === driver) ?? plans[0];
  if (!current) return null;
  const name = providerClients.get(current.driver)?.label ?? current.driver;
  const tone = current.used === null ? null : limitTone(100 - current.used, false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <button
                type="button"
                className={cn(
                  shelfStatClassName,
                  "relative cursor-pointer transition-opacity duration-150 hover:opacity-80 data-popup-open:opacity-80 after:absolute after:-inset-1",
                )}
                aria-label={
                  current.used === null
                    ? gt`Limits`
                    : gt`Limits: ${{ agent: name }} has used ${{ used: current.used }}% of the week`
                }
              />
            }
          />
        }
        label={<T>Limits</T>}
      >
        <ShelfStat
          mark={<StatRing percent={current.used} tone={tone} />}
          label={gt({ context: "how much of this week's limit is used" })`Weekly`}
          value={current.used === null ? null : `${current.used}%`}
          tone={tone}
        />
      </SharedTooltipTrigger>
      <PopoverPopup
        side="top"
        align="start"
        width="md"
        padding="none"
        // A click opens it to read; only the keyboard starts on the first button.
        initialFocus={(how) => how === "keyboard"}
      >
        <div className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_2.25rem] items-center gap-x-3 px-3 pt-1 text-xs">
          {plans.map((plan) => (
            <PlanSection
              key={plan.driver}
              environmentId={environmentId}
              plan={plan}
              providers={providers}
            />
          ))}
        </div>
        <div className="p-1 pt-2">
          <button
            type="button"
            className="flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.09] hover:text-foreground focus-visible:bg-foreground/[0.09] focus-visible:text-foreground"
            onClick={() => {
              openUsageLimits();
              setOpen(false);
              void navigate({ to: "/usage" });
            }}
          >
            <T>All usage</T>
            <ChevronRightIcon aria-hidden className="size-3.5" />
          </button>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function PlanSection({
  environmentId,
  plan,
  providers,
}: {
  readonly environmentId: EnvironmentId;
  readonly plan: PlanLimits;
  readonly providers: Parameters<typeof planLimits>[0];
}) {
  const m = useMessages();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const name = providerClients.get(plan.driver)?.label ?? plan.driver;
  // The limits of one plan end together, so the time is said once, beside its name.
  const resets = plan.windows[0] ? formatResetsIn(plan.windows[0], now, m) : null;
  return (
    <>
      <h3 className="col-span-3 flex h-8 items-center gap-2 text-sm font-medium text-foreground not-first:mt-1.5">
        <ProviderInstanceIcon driverKind={plan.driver} displayName={name} iconClassName="size-4" />
        {name}
        {resets === null ? null : (
          <span className="ms-auto text-xs font-normal text-muted-foreground tabular-nums first-letter:uppercase">
            {resets}
          </span>
        )}
      </h3>
      {plan.windows.length > 0 ? (
        plan.windows.map((window) => {
          const used = usedPercent(window);
          const tone = limitTone(100 - used, false);
          return (
            <Fragment key={window.id}>
              <span className="flex h-6 items-center truncate text-muted-foreground">
                {window.label}
              </span>
              <span aria-hidden className="h-1 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className={cn(
                    "block h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none",
                    BAR_TONE[tone ?? "normal"],
                  )}
                  style={{ width: `${used}%` }}
                />
              </span>
              <span className="text-end font-medium text-foreground tabular-nums">{used}%</span>
            </Fragment>
          );
        })
      ) : plan.needsUsageAccess ? (
        <div className="col-span-3 -mx-2.5 grid grid-cols-[auto_1fr_auto]">
          <UsageAccessRow
            environmentId={environmentId}
            instanceId={plan.instanceId}
            providers={providers}
          />
        </div>
      ) : (
        <p className="col-span-3 flex h-6 items-center text-muted-foreground">
          {plan.signedOut ? <T>Not signed in.</T> : <T>Appears after the first message.</T>}
        </p>
      )}
    </>
  );
}

const BAR_TONE: Record<NonNullable<UsageTone> | "normal", string> = {
  normal: "bg-primary",
  warning: "bg-warning",
  error: "bg-error",
};
