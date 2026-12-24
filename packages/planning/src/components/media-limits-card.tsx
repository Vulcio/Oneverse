import { MEDIA_MOST_MB, MEDIA_SIDES } from "@oneverse/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";

/** null: what the server says, or for the server itself the built-in ones. */
interface MediaLimitsSaid {
  mediaMaxSide: number | null;
  mediaMaxPictureMb: number | null;
  mediaMaxVideoMb: number | null;
}
const SIDE_NAMES = { 1920: "media.limits.sides.hd", 3840: "media.limits.sides.uhd", 0: "media.limits.sides.whole" } as const;
type Side = keyof typeof SIDE_NAMES;

/**
 * What images and videos are kept as (issue #910): an organisation's
 * choice, on its page, or the server's, in Admin > Storage. Left empty, it's
 * `usual`: the server's for an organisation, else what's built in.
 */
export function MediaLimitsCard({ said, usual, server = false, onSave }: { said: MediaLimitsSaid; usual: { side: number; picture: number; video: number } | null; server?: boolean; onSave: (limits: { mediaMaxSide: Side | null; mediaMaxPictureMb: number | null; mediaMaxVideoMb: number | null }) => Promise<unknown> }) {
  const { t } = useTranslation();
  const [side, setSide] = useState(said.mediaMaxSide === null ? "" : String(said.mediaMaxSide));
  const [picture, setPicture] = useState(String(said.mediaMaxPictureMb ?? ""));
  const [video, setVideo] = useState(String(said.mediaMaxVideoMb ?? ""));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = (value: string, most: number) => !value.trim() || (Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= most);
  const usually = (value: string | null) => (value === null ? "" : t(server ? "media.limits.builtIn" : "media.limits.usual", { value }));
  const sideName = (value: number) => t(SIDE_NAMES[value as Side] ?? "media.limits.sides.uhd");

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave({ mediaMaxSide: side === "" ? null : (Number(side) as Side), mediaMaxPictureMb: picture.trim() ? Number(picture) : null, mediaMaxVideoMb: video.trim() ? Number(video) : null });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };
  const size = (id: string, label: string, value: string, set: (value: string) => void, most: number, placeholder: number | undefined) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={1}
        max={most}
        value={value}
        placeholder={usually(placeholder === undefined ? null : String(placeholder))}
        onChange={(event) => {
          set(event.target.value);
          setSaved(false);
        }}
        data-testid={id}
      />
    </div>
  );
  return (
    <Card data-testid="media-limits-card">
      <CardHeader>
        <CardTitle className="text-sm">{t("media.limits.title")}</CardTitle>
        <CardDescription>{t(server ? "media.limits.serverHint" : "media.limits.organizationHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="media-limits-side">{t("media.limits.side")}</Label>
          <NativeSelect
            id="media-limits-side"
            value={side}
            onChange={(event) => {
              setSide(event.target.value);
              setSaved(false);
            }}
            data-testid="media-limits-side"
          >
            <option value="">{usually(usual ? sideName(usual.side) : "…")}</option>
            {MEDIA_SIDES.map((one) => (
              <option key={one} value={one}>
                {sideName(one)}
              </option>
            ))}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">{t("media.limits.sideHint")}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {size("media-limits-picture", t("media.limits.picture"), picture, setPicture, MEDIA_MOST_MB.picture, usual?.picture)}
          {size("media-limits-video", t("media.limits.video"), video, setVideo, MEDIA_MOST_MB.video, usual?.video)}
        </div>
        <p className="text-xs text-muted-foreground">{t("media.limits.videoHint")}</p>
        {error ? <FieldError>{error}</FieldError> : null}
        <Button className="self-start" disabled={busy || !valid(picture, MEDIA_MOST_MB.picture) || !valid(video, MEDIA_MOST_MB.video)} onClick={() => void save()} data-testid="media-limits-save">
          {t(saved ? "media.limits.saved" : busy ? "media.limits.saving" : "media.limits.save")}
        </Button>
      </CardContent>
    </Card>
  );
}
