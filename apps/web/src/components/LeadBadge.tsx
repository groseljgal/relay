import { CrownIcon } from "lucide-react";
import { useGT } from "gt-react";

import { Badge } from "./ui/badge";

/** Marks the thread that leads its project, beside its title. */
export function LeadBadge() {
  const gt = useGT();
  return (
    <Badge data-lead-badge size="sm" variant="secondary">
      <CrownIcon aria-hidden />
      {gt({ context: "badge on the thread that leads its project's work" })`Lead`}
    </Badge>
  );
}
