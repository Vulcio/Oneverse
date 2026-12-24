import { SHADER_CONTROLS, readIsfValues, type IsfInput, type IsfValue } from "@oneverse/core";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ColorInput } from "@oneverse/ui/components/color-input";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Slider } from "@oneverse/ui/components/slider";
import { groupText } from "@oneverse/ui/lib/texts";

const SPEC_ORDER: string[] = Object.keys(SHADER_CONTROLS);
const hex = (rgba: number[]) => `#${rgba.slice(0, 3).map((one) => Math.round(one * 255).toString(16).padStart(2, "0")).join("")}`;

/**
 * A shader's controls (issues #297, #324, #327), for a screen's background
 * and a picture's filter: one for each of its inputs that isn't filled by
 * the screen, the standard ones first, in the spec's order and under its
 * names. `values` are those saved; `onChange` gets them with the change,
 * none once they're reset.
 */
export function ShaderControls({ inputs, values: saved, onChange, ownLabel, testId }: { inputs: IsfInput[]; values: Record<string, IsfValue>; onChange: (values: Record<string, IsfValue>, changed: string | null) => void; /** What the shader's own inputs are called; a standard one has the spec's name everywhere. */ ownLabel: (input: IsfInput) => string; testId: string }) {
  const { t } = useTranslation();
  const values = readIsfValues(inputs, saved);
  const set = (name: string, value: IsfValue) => onChange({ ...saved, [name]: value }, name);
  const shown = inputs
    .filter((input) => !input.songverse && input.name in values)
    .map((input, at) => ({ input, order: input.standard ? SPEC_ORDER.indexOf(input.name) : SPEC_ORDER.length + at }))
    .sort((a, b) => a.order - b.order);
  if (!shown.length) return <span className="text-xs text-muted-foreground">{t("screens.editor.shaderNoControls")}</span>;
  return (
    <>
      {shown.map(({ input }) => {
        const value = values[input.name]!;
        const label = input.standard ? groupText(t, "screens.editor.shaderControlNames", input.name) : ownLabel(input);
        return (
          <div key={input.name} className="flex flex-col gap-0.5" data-testid={testId} data-name={input.name}>
            <span className="text-xs">{input.type === "point2D" ? t("screens.editor.shaderPoint", { label }) : label}</span>
            {input.type === "float" ? (
              <Slider label={label} value={value as number} min={input.min ?? 0} max={input.max ?? 1} step={Math.max(0.001, ((input.max ?? 1) - (input.min ?? 0)) / 100)} onChange={(one) => set(input.name, one)} />
            ) : input.type === "long" && input.values.length > 0 ? (
              <NativeSelect aria-label={label} value={String(value)} onChange={(event) => set(input.name, Number(event.target.value))}>
                {input.values.map((one, i) => (
                  <option key={one} value={one}>
                    {input.labels[i] || one}
                  </option>
                ))}
              </NativeSelect>
            ) : input.type === "long" ? (
              <Slider label={label} value={value as number} min={input.min ?? 0} max={input.max ?? 10} step={1} onChange={(one) => set(input.name, one)} />
            ) : input.type === "bool" ? (
              <input type="checkbox" className="size-4" checked={value as boolean} onChange={(event) => set(input.name, event.target.checked)} aria-label={label} />
            ) : input.type === "color" ? (
              <ColorInput value={hex(value as number[])} onChange={(color) => set(input.name, [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).concat((value as number[])[3] ?? 1))} />
            ) : input.type === "point2D" ? (
              <div className="flex gap-2">
                {[0, 1].map((axis) => (
                  <Input
                    key={axis}
                    type="number"
                    step="any"
                    className="h-8"
                    value={(value as number[])[axis]}
                    onChange={(event) => {
                      const point = [...(value as number[])];
                      point[axis] = Number(event.target.value) || 0;
                      set(input.name, point);
                    }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      <Button variant="outline" size="sm" className="w-fit" onClick={() => onChange({}, null)}>
        {t("screens.editor.shaderReset")}
      </Button>
    </>
  );
}
