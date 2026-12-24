import { SCREEN_QR_KINDS, type ScreenWidget } from "@oneverse/core";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";

/** What a QR code widget holds (issue #289): an address, an event, a contact card or a Wi-Fi network, and their fields; a template's, or a slide's (issue #911). */
export function QrFields({ qr, onChange }: { qr: ScreenWidget["options"]["qr"]; onChange: (change: Partial<ScreenWidget["options"]["qr"]>) => void }) {
  const { t } = useTranslation();
  const text = (field: "url" | "title" | "place" | "name" | "phone" | "email" | "organization" | "ssid" | "password", max: number, type = "text") => (
    <Field label={t(`screens.editor.qr.${field}`)}>
      <Input type={type} value={qr[field]} maxLength={max} onChange={(e) => onChange({ [field]: e.target.value })} data-testid={`theme-widget-qr-${field}`} />
    </Field>
  );
  return (
    <>
      <Field label={t("screens.editor.qr.kind")}>
        <NativeSelect value={qr.kind} onChange={(e) => onChange({ kind: e.target.value as ScreenWidget["options"]["qr"]["kind"] })} data-testid="theme-widget-qr-kind">
          {SCREEN_QR_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`screens.editor.qr.kinds.${kind}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {qr.kind === "url" ? text("url", 500, "url") : null}
      {qr.kind === "event" ? (
        <>
          {text("title", 120)}
          <Field label={t("screens.editor.qr.start")}>
            <Input type="datetime-local" value={qr.start} onChange={(e) => onChange({ start: e.target.value.slice(0, 16) })} data-testid="theme-widget-qr-start" />
          </Field>
          <Field label={t("screens.editor.qr.end")}>
            <Input type="datetime-local" value={qr.end} onChange={(e) => onChange({ end: e.target.value.slice(0, 16) })} />
          </Field>
          {text("place", 200)}
          {text("url", 500, "url")}
        </>
      ) : null}
      {qr.kind === "contact" ? (
        <>
          {text("name", 120)}
          {text("phone", 40, "tel")}
          {text("email", 200, "email")}
          {text("organization", 120)}
          {text("url", 500, "url")}
        </>
      ) : null}
      {qr.kind === "wifi" ? (
        <>
          {text("ssid", 64)}
          <Field label={t("screens.editor.qr.security")}>
            <NativeSelect value={qr.security} onChange={(e) => onChange({ security: e.target.value as "WPA" | "WEP" | "nopass" })}>
              <option value="WPA">WPA/WPA2/WPA3</option>
              <option value="WEP">WEP</option>
              <option value="nopass">{t("screens.editor.qr.open")}</option>
            </NativeSelect>
          </Field>
          {qr.security !== "nopass" ? text("password", 64) : null}
        </>
      ) : null}
    </>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  );
}
