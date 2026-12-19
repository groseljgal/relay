import type { PreviewAnnotationPayload, ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { type ComposerImageAttachment, useComposerDraftStore } from "~/composerDraftStore";
import { capturePreviewAnnotationScreenshot } from "~/lib/previewAnnotation";
import { readComposerImageBytes } from "../chat/composerAttachmentFiles";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";

/** Adds a page, an element or a selection, with its picture, to the thread's next message. */
export function useAttachAnnotation(threadRef: ScopedThreadRef) {
  const gt = useGT();
  const addPreviewAnnotation = useComposerDraftStore((store) => store.addPreviewAnnotation);
  const addImage = useComposerDraftStore((store) => store.addImage);
  return async (picked: PreviewAnnotationPayload, screenshotFailed = false) => {
    // Send annotations even if the optional crop fails or stalls; drop failed screenshots so prompts cannot
    // claim an attachment.
    const capture = capturePreviewAnnotationScreenshot(picked);
    const cropDropped = screenshotFailed || capture.status === "failed";
    const annotation = capture.status === "failed" ? { ...picked, screenshot: null } : picked;
    if (capture.status === "captured") await readComposerImageBytes(capture.file);
    addPreviewAnnotation(threadRef, annotation);
    if (cropDropped) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not capture the picked element`,
          description: gt`The annotation was kept without the screenshot.`,
        }),
      );
    }
    const screenshotFile = capture.status === "captured" ? capture.file : null;
    const image =
      screenshotFile && annotation.screenshot
        ? ({
            type: "image",
            id: annotation.id,
            name: screenshotFile.name,
            mimeType: screenshotFile.type,
            sizeBytes: screenshotFile.size,
            previewUrl: annotation.screenshot.dataUrl,
            file: screenshotFile,
          } satisfies ComposerImageAttachment)
        : null;
    if (image) {
      addImage(threadRef, image);
    }
    return { annotation, image };
  };
}
