import { getLanguageDisplayName, ISO_639_1_CODES } from "@oneverse/core";
import { Captions, Volume2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { trackFile, TRACKS_ACCEPT, type VideoTrackEntries, type VideoTrackEntry } from "../video-tracks";
import { DropZone, Field } from "./set-media-fields";

/** The languages a set's video is heard in and its subtitles (issue #996): those found in the file, those added to it; whoever runs the screens picks one. */
export function VideoTracksField({ value, onChange }: { value: VideoTrackEntries; onChange: (change: (now: VideoTrackEntries) => VideoTrackEntries) => void }) {
  const { t, i18n } = useTranslation();
  const [wrong, setWrong] = useState<string | null>(null);
  const sounds = value.tracks.filter((one) => one.kind === "audio");
  const nameOf = (one: VideoTrackEntry) => [one.language && getLanguageDisplayName(one.language, i18n.language), one.name].filter(Boolean).join(", ") || t("sets.media.videoTracks.unknown");
  const edit = (key: string, language: string | null) => onChange((now) => ({ ...now, tracks: now.tracks.map((one) => (one.key === key ? { ...one, language } : one)) }));
  const remove = (key: string) => onChange((now) => ({ ...now, original: now.original === key ? null : now.original, tracks: now.tracks.filter((one) => one.key !== key) }));
  const add = async (files: File[]) => {
    setWrong(null);
    for (const file of files) {
      const one = await trackFile(file);
      if (one) onChange((now) => ({ ...now, tracks: [...now.tracks, one] }));
      else setWrong(t("sets.media.videoTracks.notOne", { name: file.name }));
    }
  };
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-3" data-testid="set-video-tracks">
      <legend className="px-1 text-sm font-medium">{t("sets.media.videoTracks.title")}</legend>
      {sounds.length > 0 ? (
        <Row icon="audio" label={t("sets.media.videoTracks.own")} language={value.own} onLanguage={(own) => onChange((now) => ({ ...now, own }))} />
      ) : null}
      {value.tracks.map((one) => (
        <Row key={one.key} icon={one.kind} label={one.name ?? t(one.kind === "audio" ? "sets.media.videoTracks.audio" : "sets.media.videoTracks.captions")} language={one.language} needed onLanguage={(language) => edit(one.key, language)} onRemove={() => remove(one.key)} removeLabel={t("sets.media.videoTracks.remove", { track: nameOf(one) })} />
      ))}
      {sounds.length > 0 ? (
        <Field label={t("sets.media.videoTracks.original")}>
          <NativeSelect value={value.original ?? ""} onChange={(event) => onChange((now) => ({ ...now, original: event.target.value || null }))} data-testid="set-video-original">
            <option value="">{value.own ? getLanguageDisplayName(value.own, i18n.language) : t("sets.media.videoTracks.own")}</option>
            {sounds.map((one) => (
              <option key={one.key} value={one.key}>
                {nameOf(one)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <DropZone accept={TRACKS_ACCEPT} multiple label={t("sets.media.videoTracks.add")} hint={t("sets.media.videoTracks.kinds")} onFiles={(files) => void add(files)} testId="set-video-track" />
      {wrong ? <FieldError>{wrong}</FieldError> : null}
    </fieldset>
  );
}

function Row({ icon, label, language, needed = false, onLanguage, onRemove, removeLabel }: { icon: VideoTrackEntry["kind"]; label: string; language: string | null; /** It isn't kept without one. */ needed?: boolean; onLanguage: (language: string | null) => void; onRemove?: () => void; removeLabel?: string }) {
  const { t, i18n } = useTranslation();
  const Icon = icon === "audio" ? Volume2 : Captions;
  const languages = useMemo(() => [...new Set([...ISO_639_1_CODES, ...(language ? [language] : [])])].map((code) => ({ code, name: getLanguageDisplayName(code, i18n.language) })).sort((a, b) => a.name.localeCompare(b.name)), [language, i18n.language]);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="set-video-track-row" data-kind={icon}>
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-24 flex-1 truncate">{label}</span>
      <NativeSelect className="max-w-52" value={language ?? ""} onChange={(event) => onLanguage(event.target.value || null)} aria-label={t("sets.media.videoTracks.language", { track: label })} data-testid="set-video-track-language">
        <option value="">{t(needed ? "sets.media.videoTracks.choose" : "sets.media.videoTracks.unknown")}</option>
        {languages.map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </NativeSelect>
      {onRemove ? (
        <Button type="button" size="icon" variant="ghost" onClick={onRemove} aria-label={removeLabel} title={removeLabel} data-testid="set-video-track-remove">
          <X />
        </Button>
      ) : null}
      {needed && !language ? <p className="basis-full text-xs text-warning">{t("sets.media.videoTracks.notKept")}</p> : null}
    </div>
  );
}
