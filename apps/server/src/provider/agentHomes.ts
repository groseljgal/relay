import {
  ClaudeSettings,
  CodexSettings,
  type ProviderInstanceConfig,
  type ProviderInstanceConfigMap,
  resolveProviderInstanceEnabled,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { resolveClaudeHomePath } from "./Drivers/ClaudeHome.ts";
import { resolveCodexHomeLayout } from "./Drivers/CodexHomeLayout.ts";

const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);
const decodeCodexSettings = Schema.decodeUnknownOption(CodexSettings);

const enabledInstances = (
  providerInstances: ProviderInstanceConfigMap,
  driver: "claudeAgent" | "codex",
) =>
  Object.values(providerInstances).filter(
    (instance) => instance.driver === driver && resolveProviderInstanceEnabled(instance),
  );

/** The config folders of the enabled Claude and Codex instances, such as `~/.claude`. */
export const agentHomes = Effect.fn("agentHomes")(function* (
  providerInstances: ProviderInstanceConfigMap,
) {
  const env = yield* HostProcess.Environment;
  // An instance's own environment can move its home, as it does when T3 starts the agent.
  const variable = (instance: ProviderInstanceConfig, name: string) => {
    const value = instance.environment?.findLast((entry) => entry.name === name)?.value;
    return (typeof value === "string" ? value : env[name])?.trim() ?? "";
  };
  const claude: Array<{ readonly folder: string; readonly isDefault: boolean }> = [];
  for (const instance of enabledInstances(providerInstances, "claudeAgent")) {
    const config = decodeClaudeSettings(instance.config ?? {});
    if (Option.isNone(config)) continue;
    const configDir = variable(instance, "CLAUDE_CONFIG_DIR");
    claude.push({
      folder: yield* resolveClaudeHomePath(config.value, { CLAUDE_CONFIG_DIR: configDir }),
      isDefault: config.value.homePath.trim().length === 0 && configDir.length === 0,
    });
  }
  const codex: Array<string> = [];
  for (const instance of enabledInstances(providerInstances, "codex")) {
    const config = decodeCodexSettings(instance.config ?? {});
    if (Option.isNone(config)) continue;
    const codexHome = variable(instance, "CODEX_HOME");
    // Managed Codex keeps its configured shared home and sets CODEX_HOME itself at launch.
    const settings =
      config.value.setupMode !== "managed" &&
      config.value.homePath.trim().length === 0 &&
      codexHome.length > 0
        ? { ...config.value, homePath: codexHome }
        : config.value;
    codex.push((yield* resolveCodexHomeLayout(settings)).sharedHomePath);
  }
  return { claude, codex };
});
