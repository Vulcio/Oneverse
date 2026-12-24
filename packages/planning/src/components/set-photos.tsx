import { deckReadVideoTime, deckVideoTime, placePhoto, SET_PHOTO_LEAST, SET_PHOTO_STYLES, SET_PHOTOS_MAX, setPhotoSeconds, type MediaPhotoUse, type SetPhotoStyle } from "@oneverse/core";
import { ChevronLeft, ChevronRight, Crop, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { usePlanning } from "../host";
import { PHOTO_ACCEPT, photoFile } from "../photo-file";
import { PhotoCropper } from "./photo-cropper";
import { Check, DropZone, Field, FitField, KeepField, MediaForm, messageOf, movedTo, NameField, useFromMedia, useSaveList, type MediaEntry, type SetMediaFormProps } from "./set-media-fields";

/** How long a photo stays, to pick from (seconds). */
const PHOTO_SECONDS = [3, 5, 8, 10, 15, 20, 30, 60];
const STYLE_NAMES = { plain: "sets.media.stylePlain", zoom: "sets.media.styleZoom", canvas: "sets.media.styleCanvas" } as const satisfies Record<SetPhotoStyle, string>;

interface Photo extends MediaEntry {
  url: string;
  /** Its crop and point of interest. */
  use: MediaPhotoUse;
}

/** A set's own photos (issue #906): one item, a gallery shown one photo after the other. */
export function PhotosForm({ set, item, segmentId, onSaved }: SetMediaFormProps) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const { save, had, sending, error, setError, status } = useSaveList({ set, item, segmentId, onSaved });
  const was = item?.deck?.media?.kind === "photos" ? item.deck.media : null;
  const [name, setName] = useState(item?.deck?.name ?? "");
  const [seconds, setSeconds] = useState<number | null>(was ? was.seconds : 8);
  /** The whole gallery's time, as typed; null when each photo has its own. */
  const [total, setTotal] = useState<string | null>(was?.total ? deckVideoTime(was.total) : null);
  const [loop, setLoop] = useState(was?.loop ?? false);
  const [fit, setFit] = useState(was?.fit ?? "contain");
  const [style, setStyle] = useState<SetPhotoStyle>(was?.style ?? "plain");
  const [photos, setPhotos] = useState<Photo[] | null>(item ? null : []);
  /** The photo being cropped. */
  const [cropping, setCropping] = useState<string | null>(null);
  /** Files being read, a HEIC made a JPEG: how many are left. */
  const [reading, setReading] = useState(0);
  const [keep, setKeep] = useState(false);
  const fromMedia = useFromMedia({
    set,
    kind: "picture",
    multiple: true,
    onPick: (items) => setPhotos((now) => [...(now ?? []), ...items.map((one) => ({ key: crypto.randomUUID(), mediaId: one.id, name: one.name, url: one.url ?? "", use: { ...(one.use?.crop && { crop: one.use.crop }), ...(one.use?.focus && { focus: one.use.focus }) } }))]),
  });
  const dragged = useRef<string | null>(null);
  const addresses = useRef<string[]>([]);
  useEffect(() => () => addresses.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const itemId = item?.id;
  /** The item's photos, as its slides have them. */
  const read = async (id: string) => {
    const deck = (await api.getSetlistSong(set.id, id)).deck;
    const uses = deck?.media?.kind === "photos" ? deck.media.photos : undefined;
    const slides = deck?.document.slides ?? [];
    had.current = slides.map((slide) => slide.id);
    return slides.map((slide): Photo => {
      const picture = slide.elements.find((element) => element.kind === "picture");
      return { key: slide.id, slideId: slide.id, name: slide.name ?? "", url: deck!.files.find((file) => file.id === picture?.file)?.url ?? "", use: uses?.[slide.id] ?? {} };
    });
  };
  useEffect(() => {
    if (!itemId) return;
    let live = true;
    read(itemId).then(
      (found) => live && setPhotos((now) => [...found, ...(now ?? [])]),
      (err: unknown) => live && setError(messageOf(err)),
    );
    return () => {
      live = false;
    };
  }, [itemId]);

  const add = async (files: File[]) => {
    setError(null);
    setReading((left) => left + files.length);
    const refused: string[] = [];
    // One after the other: a photo from a phone takes a lot of memory to convert.
    for (const file of files) {
      const photo = await photoFile(file).catch(() => null);
      if (photo) {
        const url = URL.createObjectURL(photo);
        addresses.current.push(url);
        setPhotos((now) => [...(now ?? []), { key: url, file: photo, name: file.name, url, use: {} }]);
      } else refused.push(file.name);
      setReading((left) => left - 1);
    }
    if (refused.length) setError(t("sets.media.notPhotos", { names: refused.join(", ") }));
  };

  const all = photos ?? [];
  const move = (key: string, to: number) => setPhotos((now) => movedTo(now ?? [], key, to));
  const whole = total === null ? undefined : deckReadVideoTime(total);
  /** A time for the whole gallery that isn't one. */
  const wrongTotal = total !== null && !whole;
  const each = setPhotoSeconds({ seconds: total === null ? seconds : null, total: whole ?? undefined }, all.length);
  const least = all.length * SET_PHOTO_LEAST;
  const tooShort = !!whole && whole < least;

  const submit = async () => {
    const failed = await save(all, name.trim() || t("sets.media.photosName"), (slideOf) => ({
      kind: "photos",
      seconds: total === null ? seconds : null,
      ...(whole && { total: whole }),
      loop: loop && each !== null,
      fit,
      style,
      photos: Object.fromEntries(all.flatMap((photo) => (slideOf(photo) && (photo.use.crop || photo.use.focus) ? [[slideOf(photo)!, photo.use]] : []))),
    }), keep);
    if (failed.length && itemId) setPhotos([...(await read(itemId)), ...failed]);
  };

  const cropped = all.find((photo) => photo.key === cropping);
  if (fromMedia.picker) return fromMedia.picker;
  if (cropped) return <PhotoCropper url={cropped.url} name={cropped.name} use={cropped.use} onChange={(use) => setPhotos((now) => (now ?? []).map((one) => (one.key === cropped.key ? { ...one, use } : one)))} onDone={() => setCropping(null)} />;

  const choices = [...PHOTO_SECONDS, ...(seconds && !PHOTO_SECONDS.includes(seconds) ? [seconds] : [])].sort((a, b) => a - b);
  return (
    <MediaForm busy={!!sending} disabled={!all.length || reading > 0 || all.length > SET_PHOTOS_MAX || wrongTotal} editing={!!item} error={error} onSubmit={() => void submit()} status={status}>
      <DropZone accept={PHOTO_ACCEPT} multiple label={t("sets.media.choosePhotos")} hint={t("sets.media.photoKinds")} onFiles={(files) => void add(files)} testId="set-media-photos" />
      {fromMedia.button}
      {reading > 0 ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t("sets.media.reading", { count: reading })}
        </p>
      ) : null}
      {all.length > SET_PHOTOS_MAX ? <FieldError>{t("sets.media.tooMany", { count: SET_PHOTOS_MAX })}</FieldError> : null}
      {all.length > 0 ? (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2" aria-label={t("sets.media.order")} data-testid="set-media-list">
          {all.map((photo, index) => (
            <li
              key={photo.key}
              className="relative overflow-hidden rounded-md border"
              draggable
              onDragStart={(event) => {
                dragged.current = photo.key;
                event.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => (dragged.current = null)}
              onDragOver={(event) => {
                if (!dragged.current) return;
                event.preventDefault();
                if (dragged.current !== photo.key) move(dragged.current, index);
              }}
              data-testid="set-media-photo"
              data-name={photo.name}
            >
              <Thumb photo={photo} fit={fit} canvas={style === "canvas"} />
              <Button type="button" variant="secondary" size="icon" className="absolute top-1 right-1 size-7" aria-label={t("sets.media.removePhoto", { number: index + 1 })} onClick={() => setPhotos((now) => (now ?? []).filter((one) => one.key !== photo.key))} data-testid="set-media-remove">
                <X />
              </Button>
              <div className="flex items-center justify-between bg-card px-1 text-xs tabular-nums">
                <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === 0} aria-label={t("sets.media.earlier", { number: index + 1 })} onClick={() => move(photo.key, index - 1)} data-testid="set-media-earlier">
                  <ChevronLeft />
                </Button>
                {index + 1}
                <Button type="button" variant={photo.use.crop || photo.use.focus ? "default" : "ghost"} size="icon" className="size-7" aria-label={t("sets.media.cropPhoto", { number: index + 1 })} aria-pressed={!!(photo.use.crop || photo.use.focus)} onClick={() => setCropping(photo.key)} data-testid="set-media-crop">
                  <Crop />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === all.length - 1} aria-label={t("sets.media.later", { number: index + 1 })} onClick={() => move(photo.key, index + 1)} data-testid="set-media-later">
                  <ChevronRight />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      <NameField value={name} onChange={setName} placeholder={t("sets.media.photosName")} />
      <div className="grid gap-3 sm:grid-cols-2">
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
        {style === "canvas" ? <span /> : <FitField value={fit} onChange={setFit} />}
        <Field label={t("sets.media.eachPhoto")}>
          <NativeSelect
            value={total === null ? (seconds ?? "") : "total"}
            onChange={({ target: { value } }) => {
              setTotal(value === "total" ? deckVideoTime(all.length * (seconds ?? 8) || 60) : null);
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
      {wrongTotal ? <FieldError>{t("sets.media.wrongTotal")}</FieldError> : null}
      {tooShort ? (
        <p role="alert" className="text-sm text-warning" data-testid="set-media-too-short">
          {t("sets.media.tooShort", { count: all.length, least: deckVideoTime(least) })}
        </p>
      ) : each && all.length > 1 && !wrongTotal ? (
        <p className="text-xs text-muted-foreground tabular-nums" data-testid="set-media-lasts">
          {total === null ? t("sets.media.inAll", { time: deckVideoTime(each * all.length) }) : t("sets.media.secondsEach", { seconds: Math.round(each * 10) / 10 })}
        </p>
      ) : null}
      {each ? <Check checked={loop} onChange={setLoop} label={t("sets.media.loopPhotos")} testId="set-media-loop" /> : null}
      {all.some((photo) => !photo.mediaId) ? <KeepField set={set} checked={keep} onChange={setKeep} /> : null}
    </MediaForm>
  );
}

/** A photo as the screens will place it: its crop, its point of interest, whole or filling, or a print. */
function Thumb({ photo, fit, canvas }: { photo: Photo; fit: "contain" | "cover"; canvas: boolean }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const room = canvas ? 0.8 : 1;
  const place = size ? placePhoto(size, photo.use, canvas ? "contain" : fit, { x: 80 * (1 - room), y: 45 * (1 - room), w: 160 * room, h: 90 * room }) : null;
  const { l, t, r, b } = place?.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const [across, down] = [1 - l - r, 1 - t - b];
  const share = (value: number, of: number) => `${(value / of) * 100}%`;
  return (
    <div className="relative aspect-video w-full overflow-hidden" style={{ background: canvas ? "#e6dfd2" : "#000000" }}>
      <div className="absolute overflow-hidden" style={place ? { left: share(place.x, 160), top: share(place.y, 90), width: share(place.w, 160), height: share(place.h, 90), ...(canvas && { outline: "3px solid #ffffff" }) } : { inset: 0 }}>
        <img
          src={photo.url}
          alt={photo.name}
          draggable={false}
          onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => width && height && setSize({ width, height })}
          className="absolute max-w-none"
          style={{ left: share(-l, across), top: share(-t, down), width: share(1, across), height: share(1, down), objectFit: place ? "fill" : "contain" }}
        />
      </div>
    </div>
  );
}
