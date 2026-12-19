import {
  ProviderDriverKind,
  type ServerProvider,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { planLimits } from "./weeklyLimits.logic";

const window = (id: string, kind: "session" | "weekly" | "monthly", usedPercent: number) =>
  ({ id, kind, label: id, usedPercent }) as ServerProviderUsageWindow;
const provider = (driver: string, windows?: ServerProviderUsageWindow[], enabled = true) =>
  ({
    driver: ProviderDriverKind.make(driver),
    instanceId: driver,
    enabled,
    auth: { status: windows ? "authenticated" : "unauthenticated" },
    ...(windows ? { usageLimits: { windows } } : {}),
  }) as unknown as ServerProvider;

describe("planLimits", () => {
  it("leads with the plan's own week, then each model, and leaves out the session and unused extra spend", () => {
    const limits = planLimits([
      provider("codex", [window("primary", "session", 90), window("secondary", "weekly", 12)]),
      provider("claudeAgent", [
        window("five_hour", "session", 80),
        window("seven_day_opus", "weekly", 70),
        window("seven_day", "weekly", 38),
        window("extra_usage", "monthly", 0),
      ]),
    ]);
    expect(
      limits.map(({ driver, used, windows }) => [driver, used, windows.map((w) => w.id)]),
    ).toEqual([
      ["claudeAgent", 38, ["seven_day", "seven_day_opus"]],
      ["codex", 12, ["secondary"]],
    ]);
  });

  it("keeps an agent with no reading and drops one that is turned off", () => {
    expect(
      planLimits([provider("claudeAgent"), provider("codex", [], false)]).map(
        ({ driver, used, windows, signedOut }) => [driver, used, windows, signedOut],
      ),
    ).toEqual([["claudeAgent", null, [], true]]);
  });
});
