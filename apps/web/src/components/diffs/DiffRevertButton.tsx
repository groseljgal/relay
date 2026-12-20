import { Undo2Icon } from "lucide-react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function DiffRevertButton({
  label,
  disabled,
  onRevert,
}: {
  label: string;
  disabled: boolean;
  onRevert: () => void;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={label}
          disabled={disabled}
          onClick={onRevert}
        />
      }
      label={label}
    >
      <Undo2Icon className="size-3" />
    </SharedTooltipTrigger>
  );
}
