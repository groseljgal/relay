import {
  ProviderDriverKind,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { remainingPercent, sortUsageWindows } from "@t3tools/shared/usageLimits";

export const usedPercent = (window: ServerProviderUsageWindow) => 100 - remainingPercent(window);

export interface PlanLimits {
  readonly driver: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
  /** How much of the plan's own week is used; null until the agent reports it. */
  readonly used: number | null;
  /** The plan's week first, then any limit for one model. The 5-hour window is left out. */
  readonly windows: readonly ServerProviderUsageWindow[];
  readonly needsUsageAccess: boolean;
  readonly signedOut: boolean;
}

const CLAUDE = ProviderDriverKind.make("claudeAgent");
const CODEX = ProviderDriverKind.make("codex");

/** What is used on each plan, Claude and then Codex. */
export function planLimits(providers: readonly ServerProvider[]): readonly PlanLimits[] {
  return [CLAUDE, CODEX].flatMap((driver) => {
    const provider = providers.find((entry) => entry.driver === driver && entry.enabled);
    if (!provider) return [];
    const windows = sortUsageWindows(driver, provider.usageLimits?.windows ?? []).filter(
      // Extra spend only matters once there is some.
      (window) =>
        window.kind !== "session" && (window.kind === "weekly" || usedPercent(window) > 0),
    );
    // Claude also has a week per model; only `seven_day` is the plan's own.
    const week = windows.find(
      (window) => window.kind === "weekly" && (driver !== CLAUDE || window.id === "seven_day"),
    );
    return [
      {
        driver,
        instanceId: provider.instanceId,
        used: week ? usedPercent(week) : null,
        windows: week ? [week, ...windows.filter((window) => window !== week)] : windows,
        needsUsageAccess: provider.usageLimits?.needsUsageAccess === true,
        signedOut: provider.auth.status === "unauthenticated",
      },
    ];
  });
}
