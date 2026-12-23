import { cn } from "../lib/utils";

/** A colour's swatch, the system's picker under it. */
export function ColorInput({ value, onChange, testId, className }: { value: string; onChange: (value: string) => void; testId?: string; className?: string }) {
  return (
    <span className={cn("relative inline-block size-5 shrink-0 overflow-hidden rounded border", className)} style={{ background: value }}>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute -inset-2 size-10 cursor-pointer opacity-0" aria-label={value} data-testid={testId} />
    </span>
  );
}
