import { useEffect, useEffectEvent, useRef } from "react";

import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast, type StackedThreadToastOptions } from "~/components/ui/toastHelpers";

export interface Notice extends Omit<StackedThreadToastOptions, "timeout"> {
  readonly onDismiss: () => void;
}

/**
 * Keeps a notice in the corner with the toasts for as long as `key` names something to say. A new
 * key is a new notice; a new `revision` changes the one on screen. Only the user's own closing
 * counts as dismissing it.
 */
export function useNotice(key: string | null, revision: string, build: () => Notice) {
  const idRef = useRef<string | null>(null);
  const options = useEffectEvent(() => stackedThreadToast(build()));
  const dismiss = useEffectEvent(() => build().onDismiss());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the notice into the toast manager, which draws it outside React's tree
  useEffect(() => {
    if (key === null) return;
    let withdrawn = false;
    const id = toastManager.add({
      ...options(),
      timeout: 0,
      onClose: () => {
        if (!withdrawn) dismiss();
      },
    });
    idRef.current = id;
    return () => {
      withdrawn = true;
      idRef.current = null;
      toastManager.close(id);
    };
  }, [key]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors a changed notice into the toast already on screen
  useEffect(() => {
    if (idRef.current !== null) toastManager.update(idRef.current, options());
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- The revision says when the notice's text or actions changed.
    revision,
  ]);
}
