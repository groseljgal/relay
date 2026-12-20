import type {
  EnvironmentId,
  OrchestrationV2ProviderFailureClass,
  ProviderInstanceId,
  ServerProvider,
  ThreadId,
} from "@t3tools/contracts";
import type { Dispatch, SetStateAction } from "react";
import { useProviderStatusNotice } from "./ProviderStatusBanner";
import { dismissThreadErrorBannerForSession, useThreadErrorNotice } from "./ThreadErrorBanner";

/** What stands in the thread's way, said in the corner with the toasts and never over the text. */
export function ChatNotices(props: {
  environmentId: EnvironmentId;
  providerStatus: ServerProvider | null;
  providerStatusDismissalKey: string | null;
  onOpenProviderSetup: (instanceId: ProviderInstanceId) => void;
  threadId: ThreadId;
  threadError: string | null;
  threadErrorClass: OrchestrationV2ProviderFailureClass | null;
  threadErrorCode: string | null;
  threadErrorBannerKey: string | null;
  setThreadError: (threadId: ThreadId | null, error: string | null) => void;
  setThreadErrorBannerDismissTick: Dispatch<SetStateAction<number>>;
}) {
  const {
    providerStatus,
    providerStatusDismissalKey,
    onOpenProviderSetup,
    threadId,
    threadError,
    threadErrorClass,
    threadErrorCode,
    threadErrorBannerKey,
    setThreadError,
    setThreadErrorBannerDismissTick,
  } = props;
  useProviderStatusNotice({
    environmentId: props.environmentId,
    status: providerStatus,
    dismissalKey: providerStatusDismissalKey,
    onOpenProviderSetup,
  });
  useThreadErrorNotice({
    error: threadError,
    errorClass: threadErrorClass,
    errorCode: threadErrorCode,
    onDismiss: () => {
      setThreadError(threadId, null);
      dismissThreadErrorBannerForSession(threadErrorBannerKey);
      setThreadErrorBannerDismissTick((tick) => tick + 1);
    },
  });
  return null;
}
