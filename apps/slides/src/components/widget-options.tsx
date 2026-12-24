import { DECK_TIMER_SOURCES, DECK_WIDGET_SECONDS, SCREEN_DATE_FORMATS, ScreenWidgetSchema, screenQrPayload, type DeckWidget, type DeckWidgetOptions } from "@oneverse/core";
import { QrFields } from "@oneverse/screen/components/qr-fields";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";

const NO_QR = ScreenWidgetSchema.parse({ id: "qr", kind: "qr-code", x: 0, y: 0, w: 1, h: 1 }).options.qr;
/** A countdown that warns turns amber under this many seconds. */
const WARN_SECONDS = 60;

/** What a widget on the slide shows (issue #911), by its kind; `field` names what's typed in, undone as one. */
export function WidgetOptions({ widget, onChange }: { widget: DeckWidget; onChange: (change: Partial<DeckWidgetOptions>, field?: string) => void }) {
  const { t } = useTranslation();
  const { widget: kind, options } = widget;
  const timer = kind === "countdown" || kind === "count-up";
  const source = options.source ?? "slide";
  const duration = options.duration ?? DECK_WIDGET_SECONDS;
  const length = (minutes: number, seconds: number) => onChange({ duration: Math.min(86_400, Math.max(1, minutes * 60 + seconds)) }, "duration");
  const qr = options.qr ?? NO_QR;
  return (
    <div className="flex flex-col gap-2.5" data-testid="widget-options" data-widget={kind}>
      {timer ? (
        <Field label={t("screens.editor.timerSource")}>
          <NativeSelect compact value={source} onChange={(event) => onChange({ source: event.target.value as (typeof DECK_TIMER_SOURCES)[number] })} data-testid="widget-source">
            <option value="slide">{t(kind === "countdown" ? "slidesApp.widgets.slideTime" : "slidesApp.widgets.slideUp")}</option>
            {kind === "countdown" ? <option value="until">{t("slidesApp.widgets.until")}</option> : null}
            <option value="operator">{t("slidesApp.widgets.operator")}</option>
          </NativeSelect>
        </Field>
      ) : null}
      {kind === "countdown" && source === "slide" ? (
        <div className="grid grid-cols-2 gap-2">
          <Whole label={t("screens.editor.timerMinutes")} value={Math.floor(duration / 60)} max={1440} onChange={(minutes) => length(minutes, duration % 60)} testId="widget-minutes" />
          <Whole label={t("slidesApp.widgets.seconds")} value={duration % 60} max={59} onChange={(seconds) => length(Math.floor(duration / 60), seconds)} testId="widget-seconds" />
        </div>
      ) : null}
      {kind === "countdown" && source === "until" ? (
        <Field label={t("screens.editor.timerUntil")}>
          <Input type="time" className="h-8" value={options.until ?? "10:00"} onChange={(event) => event.target.value && onChange({ until: event.target.value }, "until")} data-testid="widget-until" />
        </Field>
      ) : null}
      {timer && source === "operator" ? (
        <>
          <Field label={t("screens.editor.timerName")}>
            <Input className="h-8" value={options.timer ?? ""} maxLength={40} placeholder={t("screens.editor.timerNameMain")} onChange={(event) => onChange({ timer: event.target.value || undefined }, "timer")} data-testid="widget-timer" />
          </Field>
          <p className="text-xs text-muted-foreground">{t("slidesApp.widgets.operatorHint")}</p>
        </>
      ) : null}
      {kind === "countdown" ? (
        <>
          <Field label={t("screens.editor.timerOvertime")}>
            <NativeSelect compact value={options.overtime ?? "stop"} onChange={(event) => onChange({ overtime: event.target.value === "count" ? "count" : undefined })} data-testid="widget-overtime">
              <option value="stop">{t("screens.editor.overtimeStop")}</option>
              <option value="count">{t("slidesApp.widgets.keepCounting")}</option>
            </NativeSelect>
          </Field>
          <Check label={t("slidesApp.widgets.warn")} checked={!!options.warn} onChange={(on) => onChange({ warn: on ? WARN_SECONDS : undefined })} testId="widget-warn" />
        </>
      ) : null}
      {kind === "date" ? (
        <>
          <Field label={t("screens.editor.dateFormat")}>
            <NativeSelect compact value={options.dateFormat ?? "long"} onChange={(event) => onChange({ dateFormat: event.target.value as DeckWidgetOptions["dateFormat"] })} data-testid="widget-date-format">
              {SCREEN_DATE_FORMATS.map((format) => (
                <option key={format} value={format}>
                  {t(`screens.editor.dateFormats.${format}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Check label={t("screens.editor.dateTime")} checked={!!options.time} onChange={(on) => onChange({ time: on || undefined })} testId="widget-time" />
        </>
      ) : null}
      {kind === "clock" || (kind === "date" && options.time) ? (
        <Field label={t("screens.editor.clockFormat")}>
          <NativeSelect compact value={options.format ?? "24h"} onChange={(event) => onChange({ format: event.target.value === "12h" ? "12h" : undefined })} data-testid="widget-format">
            <option value="24h">{t("screens.editor.clock24")}</option>
            <option value="12h">{t("screens.editor.clock12")}</option>
          </NativeSelect>
        </Field>
      ) : null}
      {kind === "clock" || kind === "analog-clock" ? <Check label={t(kind === "clock" ? "screens.editor.clockSeconds" : "screens.editor.secondHand")} checked={!!options.seconds} onChange={(on) => onChange({ seconds: on || undefined })} testId="widget-with-seconds" /> : null}
      {kind === "clock" ? <Check label={t("screens.editor.clockDate")} checked={!!options.date} onChange={(on) => onChange({ date: on || undefined })} testId="widget-with-date" /> : null}
      {kind === "qr-code" ? (
        <>
          <QrFields qr={qr} onChange={(change) => onChange({ qr: { ...qr, ...change } }, "qr")} />
          {screenQrPayload(qr) ? null : (
            <p className="text-xs text-muted-foreground" data-testid="widget-qr-empty">
              {t("slidesApp.widgets.qrEmpty")}
            </p>
          )}
        </>
      ) : null}
      {kind === "next-item" ? <p className="text-xs text-muted-foreground">{t("slidesApp.widgets.nextHint")}</p> : null}
      <Field label={t("screens.editor.widgetLabel")}>
        <Input className="h-8" value={options.label ?? ""} maxLength={60} placeholder={t(kind === "qr-code" ? "slidesApp.widgets.captionHint" : "slidesApp.widgets.labelHint")} onChange={(event) => onChange({ label: event.target.value || undefined }, "label")} data-testid="widget-label-text" />
      </Field>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

function Whole({ label, value, max, onChange, testId }: { label: string; value: number; max: number; onChange: (value: number) => void; testId: string }) {
  return (
    <Field label={label}>
      <Input
        type="number"
        className="h-8"
        value={value}
        min={0}
        max={max}
        onChange={(event) => {
          const number = Math.round(Number(event.target.value));
          if (event.target.value !== "" && Number.isFinite(number)) onChange(Math.min(max, Math.max(0, number)));
        }}
        data-testid={testId}
      />
    </Field>
  );
}

function Check({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (on: boolean) => void; testId: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} data-testid={testId} />
      {label}
    </label>
  );
}
