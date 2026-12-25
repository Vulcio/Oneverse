import { deckReadVideoTime, deckVideoTime, SET_PHOTO_LEAST, SET_PHOTO_STYLES, setPhotoSeconds, type SetPhotos, type SetPhotoStyle } from "@oneverse/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Check, Field, FitField } from "./set-media-fields";

/** How long a photo stays, to pick from (seconds). */
const PHOTO_SECONDS = [3, 5, 8, 10, 15, 20, 30, 60];
const STYLE_NAMES = { plain: "sets.media.stylePlain", zoom: "sets.media.styleZoom", canvas: "sets.media.styleCanvas" } as const satisfies Record<SetPhotoStyle, string>;

/** How a gallery of `count` photos is shown - its style, its time, over and over - in a set or in a collection of Media: the fields to choose it, and what's chosen. */
export function useGalleryLook(was: Omit<SetPhotos, "photos"> | null, count: number) {
  const { t } = useTranslation();
  const [seconds, setSeconds] = useState<number | null>(was ? was.seconds : 8);
  /** The whole gallery's time, as typed; null when each photo has its own. */
  const [total, setTotal] = useState<string | null>(was?.total ? deckVideoTime(was.total) : null);
  const [loop, setLoop] = useState(was?.loop ?? false);
  const [fit, setFit] = useState(was?.fit ?? "contain");
  const [style, setStyle] = useState<SetPhotoStyle>(was?.style ?? "plain");
  const whole = total === null ? undefined : deckReadVideoTime(total);
  /** A time for the whole gallery that isn't one. */
  const wrong = total !== null && !whole;
  const each = setPhotoSeconds({ seconds: total === null ? seconds : null, total: whole ?? undefined }, count);
  const least = count * SET_PHOTO_LEAST;
  const tooShort = !!whole && whole < least;
  const choices = [...PHOTO_SECONDS, ...(seconds && !PHOTO_SECONDS.includes(seconds) ? [seconds] : [])].sort((a, b) => a - b);
  const look: Omit<SetPhotos, "photos"> = { kind: "photos", seconds: total === null ? seconds : null, ...(whole && { total: whole }), loop: loop && each !== null, fit, style };
  const fields = (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(13rem,100%),1fr))] gap-3">
        <Field label={t("sets.media.style")}>
          <NativeSelect value={style} onChange={(event) => setStyle(event.target.value as SetPhotoStyle)} data-testid="set-media-style">
            {SET_PHOTO_STYLES.map((one) => (
              <option key={one} value={one}>
                {t(STYLE_NAMES[one])}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {/* Prints are always whole. */}
        {style === "canvas" ? null : <FitField value={fit} onChange={setFit} />}
        <Field label={t("sets.media.eachPhoto")}>
          <NativeSelect
            value={total === null ? (seconds ?? "") : "total"}
            onChange={({ target: { value } }) => {
              setTotal(value === "total" ? deckVideoTime(count * (seconds ?? 8) || 60) : null);
              if (value !== "total") setSeconds(value ? Number(value) : null);
            }}
            data-testid="set-media-seconds"
          >
            <option value="">{t("sets.media.byHand")}</option>
            {choices.map((one) => (
              <option key={one} value={one}>
                {t("sets.media.seconds", { count: one })}
              </option>
            ))}
            <option value="total">{t("sets.media.sharedTime")}</option>
          </NativeSelect>
        </Field>
        {total === null ? null : (
          <Field label={t("sets.media.total")}>
            <Input value={total} placeholder="3:40" inputMode="text" onChange={(event) => setTotal(event.target.value)} data-testid="set-media-total" />
          </Field>
        )}
      </div>
      {wrong ? <FieldError>{t("sets.media.wrongTotal")}</FieldError> : null}
      {tooShort ? (
        <p role="alert" className="text-sm text-warning" data-testid="set-media-too-short">
          {t("sets.media.tooShort", { count, least: deckVideoTime(least) })}
        </p>
      ) : each && count > 1 && !wrong ? (
        <p className="text-xs text-muted-foreground tabular-nums" data-testid="set-media-lasts">
          {total === null ? t("sets.media.inAll", { time: deckVideoTime(each * count) }) : t("sets.media.secondsEach", { seconds: Math.round(each * 10) / 10 })}
        </p>
      ) : null}
      {each ? <Check checked={loop} onChange={setLoop} label={t("sets.media.loopPhotos")} testId="set-media-loop" /> : null}
    </>
  );
  return { look, wrong, fields };
}
