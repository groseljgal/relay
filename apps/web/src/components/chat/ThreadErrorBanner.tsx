import type { OrchestrationV2ProviderFailureClass } from "@t3tools/contracts";
import {
  CHATGPT_USAGE_LIMIT_CODE,
  CHATGPT_USAGE_URL,
  CHATGPT_WORKSPACE_ADMIN_REQUEST,
  CHATGPT_WORKSPACE_USAGE_LIMIT_CODE,
} from "@t3tools/shared/usageLimits";
import { getMessages, msg, useGT } from "gt-react";
import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { useNotice } from "../../hooks/useNotice";
import { ensureLocalApi } from "../../localApi";
import { toastManager } from "../ui/toast";
import { OpenAI } from "../Icons";

export function copyAdminRequest() {
  void writeTextToClipboard(CHATGPT_WORKSPACE_ADMIN_REQUEST, {
    target: "admin request",
    unavailableMessage: msg("Clipboard API is unavailable while copying admin request."),
    failureMessage: msg("Failed to copy admin request to the clipboard."),
  }).then(
    async () => {
      const m = await getMessages();
      toastManager.add({
        type: "success",
        title: m(msg("Request copied")),
        description: m(msg("Send it to your workspace admin.")),
      });
    },
    async () =>
      toastManager.add({
        type: "error",
        title: (await getMessages())(msg("Could not copy the request")),
      }),
  );
}

export function getThreadErrorBannerMessage(error: string): string {
  let payload: unknown;
  try {
    payload = JSON.parse(error);
  } catch {
    return error;
  }
  if (typeof payload !== "object" || payload === null || !("error" in payload)) {
    return error;
  }
  const nestedError = payload.error;
  if (typeof nestedError !== "object" || nestedError === null || !("message" in nestedError)) {
    return error;
  }
  return typeof nestedError.message === "string" && nestedError.message.trim().length > 0
    ? nestedError.message
    : error;
}

export function getThreadErrorBannerKey(
  threadKey: string,
  error: string | null,
  source: string | null = null,
): string | null {
  return error === null ? null : `${threadKey}\u0000${source ?? ""}\u0000${error}`;
}

export function shouldShowThreadErrorBanner(
  threadKey: string,
  error: string | null,
  isDismissed: boolean,
): boolean {
  return getThreadErrorBannerKey(threadKey, error) !== null && !isDismissed;
}

const sessionDismissedThreadErrorBannerKeys = new Set<string>();

export function dismissThreadErrorBannerForSession(bannerKey: string | null): void {
  if (bannerKey !== null) {
    sessionDismissedThreadErrorBannerKeys.add(bannerKey);
  }
}

export function isThreadErrorBannerDismissedForSession(bannerKey: string | null): boolean {
  return bannerKey !== null && sessionDismissedThreadErrorBannerKeys.has(bannerKey);
}

/** Says in the corner what stopped the thread. */
export function useThreadErrorNotice({
  error,
  errorClass,
  errorCode,
  onDismiss,
}: {
  error: string | null;
  errorClass: OrchestrationV2ProviderFailureClass | null;
  errorCode: string | null;
  onDismiss: () => void;
}) {
  const gt = useGT();
  useNotice(error === null ? null : `${errorCode}\u0000${error}`, "", () => {
    const text = error ?? "";
    const workspaceLimit = errorCode === CHATGPT_WORKSPACE_USAGE_LIMIT_CODE;
    if (workspaceLimit || errorCode === CHATGPT_USAGE_LIMIT_CODE) {
      return {
        type: "warning",
        title: gt`ChatGPT usage limit reached`,
        onDismiss,
        data: { leadingIcon: <OpenAI className="size-4" aria-hidden="true" /> },
        ...(workspaceLimit
          ? {
              description: gt`You've reached your workspace's limit for using your ChatGPT plan in other apps. Copy a request to ask your workspace admin for increased usage limits.`,
              actionProps: { children: gt`Copy request for admin`, onClick: copyAdminRequest },
            }
          : {
              actionProps: {
                children: gt`Manage usage`,
                onClick: () => void ensureLocalApi().shell.openExternal(CHATGPT_USAGE_URL),
              },
            }),
      };
    }
    const message = getThreadErrorBannerMessage(text);
    return {
      type: errorClass === "usage_limit" ? "warning" : "error",
      priority: "high",
      title: gt`Something went wrong`,
      description: message,
      onDismiss,
      ...(message === text
        ? {}
        : {
            data: {
              expandableContent: <p className="wrap-break-word whitespace-pre-wrap">{text}</p>,
            },
          }),
    };
  });
}
