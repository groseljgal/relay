import {
  CommandId,
  DEFAULT_MODEL_BY_PROVIDER,
  defaultInstanceIdForDriver,
  MessageId,
  type ModelSelection,
  type OrchestrationV2Command,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  ProviderDriverKind,
  type ProviderInstanceId,
  resolveProjectProviderInstanceEnabled,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import type * as ProjectionStore from "./ProjectionStore.ts";

export const MAX_OVERDUE_ARM_MS = 24 * 60 * 60 * 1000;

export function limitRecoveryCommand(
  thread: ProjectionStore.ProjectionLimitRecoveryCandidate,
  autoResume: boolean,
  nowMs: number,
  snooze = false,
): OrchestrationV2Command | null {
  if (
    thread.status !== "failed" ||
    thread.lastErrorClass !== "usage_limit" ||
    !thread.latestRunId ||
    !thread.usageLimitResetAt ||
    thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    thread.pendingRuntimeRequest !== null
  )
    return null;
  const resetMs = Date.parse(thread.usageLimitResetAt);
  // An already-expired window reported with a fresh failure cannot start a retry loop.
  if (
    !Number.isFinite(resetMs) ||
    resetMs <= DateTime.toEpochMillis(thread.latestRunCompletedAt ?? thread.updatedAt)
  )
    return null;
  const identity = `${thread.id}:${thread.latestRunId}:${resetMs}`;
  const recovery = thread.limitRecovery;
  if (recovery?.runId !== thread.latestRunId || recovery.resetAt !== thread.usageLimitResetAt) {
    if (nowMs - resetMs > MAX_OVERDUE_ARM_MS) return null;
    if (!autoResume && (!snooze || resetMs <= nowMs)) return null;
    return {
      type: "thread.metadata.update",
      commandId: CommandId.make(`limit-arm:${identity}`),
      threadId: thread.id,
      limitRecovery: {
        runId: thread.latestRunId,
        resetAt: thread.usageLimitResetAt,
        autoResume,
        snooze: snooze && resetMs > nowMs,
      },
    };
  }
  if (
    !recovery.autoResume ||
    resetMs > nowMs ||
    (thread.snoozedUntil != null && DateTime.toEpochMillis(thread.snoozedUntil) > nowMs)
  )
    return null;
  const deliveryIdentity = `${identity}:${recovery.requestId ?? "legacy"}`;
  return {
    type: "message.dispatch",
    commandId: CommandId.make(`limit-resume:${deliveryIdentity}`),
    messageId: MessageId.make(`limit-resume:${deliveryIdentity}`),
    threadId: thread.id,
    usageLimitContinuationOfRunId: thread.latestRunId,
    ...(recovery.requestId === undefined
      ? {}
      : { usageLimitRecoveryRequestId: recovery.requestId }),
    text: "Continue where you left off.",
    attachments: [],
    dispatchMode: { type: "start_immediately" },
    createdBy: "agent",
    creationSource: "server",
  };
}

const SWITCH_DRIVERS = ["claudeAgent", "codex"].map((driver) => ProviderDriverKind.make(driver));

/**
 * Each agent's default account that can run this project now, on the model chosen for it in
 * Settings or else its default.
 */
export const limitSwitchTargets = (
  settings: Pick<
    ServerSettings,
    | "providerInstances"
    | "projectSettingsOverrides"
    | "fallbackModelSelection"
    | "defaultModelSelection"
  >,
  projectId: ProjectId,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "installed" | "auth">>,
) =>
  SWITCH_DRIVERS.flatMap((driver) => {
    const instanceId = defaultInstanceIdForDriver(driver);
    const model = DEFAULT_MODEL_BY_PROVIDER[driver];
    const provider = providers.find((entry) => entry.instanceId === instanceId);
    if (
      model === undefined ||
      !resolveProjectProviderInstanceEnabled(settings, projectId, instanceId) ||
      (provider && (!provider.installed || provider.auth.status === "unauthenticated"))
    )
      return [];
    const chosen = [settings.fallbackModelSelection, settings.defaultModelSelection].find(
      (selection) => selection?.instanceId === instanceId,
    );
    return [{ driver, modelSelection: chosen ?? { instanceId, model } }];
  });

/** Where a thread was before it moved to the other agent, and when that limit resets. */
export interface LimitSwitchOrigin {
  readonly modelSelection: ModelSelection;
  readonly resetMs: number;
  readonly movedAtMs: number;
}

/** Starting the run the switch asked for takes seconds; a later run is the person's own. */
const SWITCHED_RUN_START_MS = 60_000;

/**
 * Takes a thread back to its own agent once that limit has reset, when the run on the other
 * agent failed for a reason of its own. Without it such a thread would never resume.
 */
export function limitReturnCommand(
  thread: Pick<
    OrchestrationV2ThreadShell,
    | "id"
    | "status"
    | "lastErrorClass"
    | "archivedAt"
    | "settledOverride"
    | "pendingRuntimeRequest"
    | "latestRunRequestedAt"
  >,
  from: LimitSwitchOrigin,
): Extract<OrchestrationV2Command, { type: "message.dispatch" }> | null {
  if (
    thread.status !== "failed" ||
    thread.lastErrorClass === "usage_limit" ||
    thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    thread.pendingRuntimeRequest !== null ||
    !thread.latestRunRequestedAt ||
    DateTime.toEpochMillis(thread.latestRunRequestedAt) > from.movedAtMs + SWITCHED_RUN_START_MS
  )
    return null;
  const identity = `limit-return:${thread.id}:${from.resetMs}`;
  return {
    type: "message.dispatch",
    commandId: CommandId.make(identity),
    messageId: MessageId.make(identity),
    threadId: thread.id,
    text: "Continue where you left off.",
    attachments: [],
    modelSelection: from.modelSelection,
    dispatchMode: { type: "start_immediately" },
    createdBy: "agent",
    creationSource: "server",
  };
}

/**
 * Continues a thread that hit its usage limit on the other agent, or null when it should wait.
 * Accounts of the same agent are never swapped: rotating them can get an account banned.
 * `limitedUntil` holds each instance's known reset, so two limited agents do not bounce a thread.
 */
export function limitSwitchCommand(input: {
  readonly thread: ProjectionStore.ProjectionLimitRecoveryCandidate;
  readonly driver: ProviderDriverKind;
  readonly targets: ReadonlyArray<{
    readonly driver: ProviderDriverKind;
    readonly modelSelection: ModelSelection;
  }>;
  readonly limitedUntil: ReadonlyMap<ProviderInstanceId, number>;
  readonly nowMs: number;
}): Extract<OrchestrationV2Command, { type: "message.dispatch" }> | null {
  const { thread, nowMs } = input;
  if (
    thread.status !== "failed" ||
    thread.lastErrorClass !== "usage_limit" ||
    !thread.latestRunId ||
    !thread.usageLimitResetAt ||
    thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    thread.pendingRuntimeRequest !== null ||
    !(Date.parse(thread.usageLimitResetAt) > nowMs)
  )
    return null;
  const target = input.targets.find(
    ({ driver, modelSelection }) =>
      driver !== input.driver &&
      !((input.limitedUntil.get(modelSelection.instanceId) ?? 0) > nowMs),
  );
  if (target === undefined) return null;
  const identity = `limit-switch:${thread.id}:${thread.latestRunId}`;
  return {
    type: "message.dispatch",
    commandId: CommandId.make(identity),
    messageId: MessageId.make(identity),
    threadId: thread.id,
    text: "Continue where you left off.",
    attachments: [],
    modelSelection: target.modelSelection,
    dispatchMode: { type: "start_immediately" },
    createdBy: "agent",
    creationSource: "server",
  };
}
