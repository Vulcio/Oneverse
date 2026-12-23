import { Lock } from "lucide-react";
import { cn } from "../lib/utils";

/** What only its owner can open (issue #172): a lock, with its words on hover and for screen readers. */
export function PrivateMark({ label, className, iconClassName }: { label: string; className?: string; iconClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center", className)} title={label} data-testid="private-mark">
      <Lock className={cn("size-3.5", iconClassName)} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}
