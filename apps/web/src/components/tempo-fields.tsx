import { clampTempo, MAX_TEMPO, MIN_TEMPO, tapTempo } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { Minus, Play, Plus, Square } from "lucide-react";
import { cn } from "@oneverse/ui/lib/utils";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/** Picks a tempo, the same wherever one is (issue #978): slower, typed, faster, or slid. `testId` names its parts: `-slower`, `-input`, `-faster`, `-slider`. */
export function TempoFields({ tempo, onChange, testId }: { tempo: number; onChange: (tempo: number) => void; testId: string }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState<string | null>(null);
  const pick = (next: number) => {
    setTyped(null);
    onChange(clampTempo(next));
  };
  return (
    <>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" onClick={() => pick(tempo - 1)} disabled={tempo <= MIN_TEMPO} aria-label={t("tempo.slower")} data-testid={`${testId}-slower`}>
          <Minus />
        </Button>
        <label className="relative min-w-0 flex-1">
          <Input
            inputMode="numeric"
            value={typed ?? String(tempo)}
            onChange={(event) => setTyped(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={() => {
              const value = Number(typed);
              if (typed?.trim() && Number.isFinite(value) && value > 0) pick(value);
              else setTyped(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            autoComplete="off"
            aria-label={t("tempo.title")}
            className="h-11 pr-10 text-center text-xl font-semibold tabular-nums md:text-xl"
            data-testid={`${testId}-input`}
          />
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">BPM</span>
        </label>
        <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" onClick={() => pick(tempo + 1)} disabled={tempo >= MAX_TEMPO} aria-label={t("tempo.faster")} data-testid={`${testId}-faster`}>
          <Plus />
        </Button>
      </div>
      <input
        type="range"
        min={40}
        max={220}
        value={tempo}
        onChange={(event) => pick(Number(event.target.value))}
        aria-label={t("tempo.title")}
        className="h-8 w-full accent-primary"
        data-testid={`${testId}-slider`}
      />
    </>
  );
}

/** "98 BPM · 4/4" with room for three digits, so what's beside it doesn't move from 98 to 102 (issue #979). */
export function TempoText({ children }: { children: string }) {
  const [, number, rest] = /^(\d+)(.*)$/s.exec(children) ?? [null, "", children];
  return (
    <span className="whitespace-pre tabular-nums [text-decoration:inherit]">
      {number ? <span className="inline-block min-w-[3ch] text-right [text-decoration:inherit]">{number}</span> : null}
      {rest}
    </span>
  );
}

/** Tap in time to set it, and hear it: `-tap` and `-start`. */
export function TempoTapStart({ playing, onTempo, onStart, testId }: { playing: boolean; onTempo: (tempo: number) => void; onStart: () => void; testId: string }) {
  const { t } = useTranslation();
  const taps = useRef<number[]>([]);
  return (
    <div className="flex gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-11 flex-1"
        title={t("metronome.tapHint")}
        onClick={() => {
          taps.current = [...taps.current, performance.now()].slice(-12);
          const tempo = tapTempo(taps.current);
          if (tempo) onTempo(clampTempo(tempo));
        }}
        data-testid={`${testId}-tap`}
      >
        {t("metronome.tap")}
      </Button>
      <Button type="button" className="h-11 flex-1" onClick={onStart} data-testid={`${testId}-start`}>
        {playing ? <Square /> : <Play />}
        {playing ? t("metronome.stop") : t("metronome.start")}
      </Button>
    </div>
  );
}

/** The time signatures a tap away; the Editor and the Metronome page have the others. */
const SIGNATURES = ["4/4", "3/4", "2/4", "6/8", "9/8", "12/8", "5/4", "7/8"] as const;
interface Signature {
  numerator: number;
  denominator: number;
}
export const signatureText = (signature: Signature) => `${signature.numerator}/${signature.denominator}`;

/** Picks a time signature, the usual ones a tap away: `-4-4`, `-6-8`… */
export function SignatureChips({ timeSignature, onChange, testId }: { timeSignature: Signature; onChange: (signature: Signature) => void; testId: string }) {
  const { t } = useTranslation();
  const chosen = signatureText(timeSignature);
  const signatures: string[] = SIGNATURES.some((one) => one === chosen) ? [...SIGNATURES] : [chosen, ...SIGNATURES];
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("metronome.timeSignature")}>
      {signatures.map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={one === chosen}
          onClick={() => {
            const [numerator, denominator] = one.split("/").map(Number) as [number, number];
            onChange({ numerator, denominator });
          }}
          className={cn("h-10 min-w-12 rounded-md border px-2 text-sm font-medium tabular-nums", one === chosen ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
          data-testid={`${testId}-${one.replace("/", "-")}`}
        >
          {one}
        </button>
      ))}
    </div>
  );
}
