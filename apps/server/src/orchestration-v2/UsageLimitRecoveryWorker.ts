import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import {
  type OrchestrationV2DomainEvent,
  ProviderDriverKind,
  type ProviderInstanceId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as DueHint from "../scheduling/DueHint.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import { routineSpan } from "@t3tools/shared/observability";
import {
  limitRecoveryCommand,
  limitReturnCommand,
  limitSwitchCommand,
  type LimitSwitchOrigin,
  limitSwitchTargets,
} from "./usageLimitRecovery.ts";

// Events that can make a thread a candidate or change its command; streaming items cannot.
const affectsLimitRecovery = (event: OrchestrationV2DomainEvent) =>
  event.type.startsWith("thread.") ||
  event.type === "run.created" ||
  event.type === "run.updated" ||
  event.type === "runtime-request.updated" ||
  event.type.startsWith("provider-session.") ||
  (event.type === "turn-item.updated" && event.payload.type === "error");

const makeSweep = Effect.gen(function* () {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const settings = yield* ServerSettings.ServerSettingsService;
  // Optional so the orchestration core keeps running without the provider registry in tests.
  const providerRegistry = yield* Effect.serviceOption(ProviderRegistry.ProviderRegistry);
  const due = DueHint.make();
  // Lost on restart, which costs at most one more refused run per agent.
  const limitedUntil = new Map<ProviderInstanceId, number>();
  const switchedRuns = new Set<RunId>();
  // ponytail: also lost on restart; a thread whose other agent failed then waits for the person.
  const movedFrom = new Map<ThreadId, LimitSwitchOrigin>();
  yield* forkParked(
    Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
      affectsLimitRecovery(event) ? due.invalidate : Effect.void,
    ),
  );
  yield* forkParked(Stream.runForEach(settings.streamChanges, () => due.invalidate));
  return Effect.fn("UsageLimitRecoveryWorker.sweep", { attributes: routineSpan })(function* () {
    const now = yield* DateTime.now;
    const nowMs = DateTime.toEpochMillis(now);
    if (yield* due.isIdle(nowMs)) return;
    const readVersion = yield* due.version;
    const preferences = yield* settings.getSettings;
    const candidates = yield* projections.getLimitRecoveryCandidates({
      now,
      autoResume: preferences.autoResumeLimitedThreads || preferences.switchLimitedThreads,
      snooze: preferences.snoozeLimitedThreads,
    });
    for (const { providerInstanceId, usageLimitResetAt } of candidates) {
      if (usageLimitResetAt) limitedUntil.set(providerInstanceId, Date.parse(usageLimitResetAt));
    }
    const providers =
      preferences.switchLimitedThreads && candidates.length > 0 && Option.isSome(providerRegistry)
        ? yield* providerRegistry.value.getProviders
        : [];
    const dispatchFailed = (threadId: ThreadId) =>
      Effect.catchCause((cause) =>
        Effect.logWarning("orchestration-v2.limit-recovery.dispatch-failed", { threadId, cause }),
      );
    let acted = false;
    for (const thread of candidates) {
      const runId = thread.latestRunId;
      const shell =
        preferences.switchLimitedThreads && runId !== null && !switchedRuns.has(runId)
          ? yield* projections.getThreadShell(thread.id)
          : null;
      const switchCommand =
        shell === null
          ? null
          : limitSwitchCommand({
              thread,
              driver:
                preferences.providerInstances[thread.providerInstanceId]?.driver ??
                ProviderDriverKind.make(thread.providerInstanceId),
              targets: limitSwitchTargets(preferences, shell.projectId, providers),
              limitedUntil,
              nowMs,
            });
      // One try per refused run: if the other agent cannot start, the reset still resumes it.
      if (switchCommand !== null && shell !== null && runId !== null) {
        switchedRuns.add(runId);
        if (thread.usageLimitResetAt)
          movedFrom.set(thread.id, {
            modelSelection: shell.modelSelection,
            resetMs: Date.parse(thread.usageLimitResetAt),
            movedAtMs: nowMs,
          });
      }
      const command =
        switchCommand ??
        limitRecoveryCommand(
          thread,
          preferences.autoResumeLimitedThreads,
          nowMs,
          preferences.snoozeLimitedThreads,
        );
      if (command === null) continue;
      acted = true;
      yield* Effect.gen(function* () {
        if (command.type === "thread.metadata.update" && command.limitRecovery != null) {
          yield* orchestrator.autoArmLimitRecovery({
            commandId: command.commandId,
            threadId: command.threadId,
            limitRecovery: command.limitRecovery,
          });
        } else {
          yield* threads.dispatch(command);
        }
      }).pipe(dispatchFailed(thread.id));
    }
    for (const [threadId, from] of movedFrom) {
      if (from.resetMs > nowMs) continue;
      movedFrom.delete(threadId);
      const shell = yield* projections.getThreadShell(threadId);
      const command = shell === null ? null : limitReturnCommand(shell, from);
      if (command === null) continue;
      acted = true;
      yield* threads.dispatch(command).pipe(dispatchFailed(threadId));
    }
    // A sweep that acted, or failed to, re-checks on the next tick.
    if (acted) return;
    const wakeAt = yield* projections.getLimitRecoveryWakeAt(now);
    const returnAt = Math.min(...[...movedFrom.values()].map(({ resetMs }) => resetMs));
    yield* due.record(readVersion, Math.min(wakeAt ?? Infinity, returnAt), nowMs);
  });
});

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const sweep = yield* makeSweep;
    const scheduler = yield* Scheduler.Scheduler;
    yield* scheduler.register("usage-limit-recovery", sweep());
  }),
);
