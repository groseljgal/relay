import type { EnvironmentId, ProviderDriverKind } from "@t3tools/contracts";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";

import { ComposerWeeklyLimits } from "./ComposerWeeklyLimits";
import { RunningNow } from "./RunningNow";
import { UsageShelfContext } from "./ShelfStat";
import { ThreadDetailsMachineLoad } from "./ThreadDetailsMachineLoad";
import { ThreadDetailsContext } from "./ThreadDetailsUsage";

/** What the thread and this computer have left. It looks out from behind the composer, 12px in on both sides. */
export function ComposerShelf({
  environmentId,
  driver,
  contextWindow,
}: {
  readonly environmentId: EnvironmentId;
  readonly driver: ProviderDriverKind | null;
  readonly contextWindow: ContextWindowSnapshot | null;
}) {
  return (
    <UsageShelfContext value={true}>
      <div
        data-slot="composer-shelf"
        className="relative z-0 mx-3 -mb-(--composer-radius) rounded-t-2xl bg-(--composer-shelf)/75 pb-(--composer-radius) backdrop-blur-xl backdrop-saturate-150 group-has-data-[composer-banner-surface=attached]/composer-surface:mb-0 group-has-data-[composer-banner-surface=attached]/composer-surface:bg-transparent group-has-data-[composer-banner-surface=attached]/composer-surface:backdrop-filter-none group-has-data-[composer-banner-surface=attached]/composer-surface:pb-0 max-sm:hidden"
      >
        <div className="flex items-center justify-between gap-4 px-4 py-1.5">
          <div className="flex min-w-0 items-center gap-4">
            {contextWindow ? <ThreadDetailsContext usage={contextWindow} /> : null}
            <ComposerWeeklyLimits environmentId={environmentId} driver={driver} />
          </div>
          <div className="flex min-w-0 items-center gap-4">
            <RunningNow />
            <ThreadDetailsMachineLoad environmentId={environmentId} />
          </div>
        </div>
      </div>
    </UsageShelfContext>
  );
}
