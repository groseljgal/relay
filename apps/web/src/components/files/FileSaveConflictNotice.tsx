import { useAtomValue } from "@effect/atom-react";
import { T } from "gt-react";

import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel } from "~/components/ui/collapsible";

import {
  fileSaveConflictAtom,
  type FileSaveTarget,
  resolveFileSaveConflict,
} from "./fileSaveSessions";

/** Asks which version to keep when a file changed on disk under unsaved edits. */
export function FileSaveConflictNotice({ target }: { readonly target: FileSaveTarget }) {
  const conflicted = useAtomValue(fileSaveConflictAtom(target));
  return (
    <Collapsible open={conflicted} className="shrink-0">
      <CollapsiblePanel>
        <div className="px-3 pt-3 pb-3 in-data-[preview-panel-mode=inline]:pt-0">
          <Alert size="compact" role="status">
            <AlertDescription>
              <T>
                This file changed on disk while you were editing it. Your edits are not saved yet.
              </T>
            </AlertDescription>
            <AlertAction>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => resolveFileSaveConflict(target, "disk")}
              >
                <T>Load from disk</T>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => resolveFileSaveConflict(target, "draft")}
              >
                <T>Keep mine</T>
              </Button>
            </AlertAction>
          </Alert>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
