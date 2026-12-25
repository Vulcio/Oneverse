import type { ReactNode } from "react";
import { Input } from "@oneverse/ui/components/input";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

export function Whole({ label, value, min = 0, max, onChange, testId }: { label: string; value: number; min?: number; max: number; onChange: (value: number) => void; testId: string }) {
  return (
    <Field label={label}>
      <Input
        type="number"
        className="h-8"
        value={value}
        min={min}
        max={max}
        onChange={(event) => {
          const number = Math.round(Number(event.target.value));
          if (event.target.value !== "" && Number.isFinite(number)) onChange(Math.min(max, Math.max(min, number)));
        }}
        data-testid={testId}
      />
    </Field>
  );
}

export function Check({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (on: boolean) => void; testId: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} data-testid={testId} />
      {label}
    </label>
  );
}
