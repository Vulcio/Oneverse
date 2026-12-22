/** A value set by dragging, with the value beside it. */
export function Slider({ value, min, max, step, unit = "", label, onChange }: { value: number; min: number; max: number; step: number; unit?: string; label?: string; onChange: (value: number) => void }) {
  return (
    <div className="flex w-full items-center gap-2">
      <input type="range" aria-label={label} className="min-w-0 flex-1 accent-primary" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {Number.isInteger(value) ? value : value.toFixed(2)}
        {unit}
      </span>
    </div>
  );
}
