import { ApiError, SPEAKER_FILE_ACCEPT, SPEAKER_FILE_LIMITS, speakerFileLimit, speakerFileType, type ApiClient, type SpeakerFile, type SpeakerSlides, type SpeakerUploadPage } from "@oneverse/core";
import { CalendarDays, Check, File as FileIcon, Presentation, Trash2, Upload } from "lucide-react";
import { Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader } from "@oneverse/ui/components/card";
import { FieldError } from "@oneverse/ui/components/field";
import { Spinner } from "@oneverse/ui/components/spinner";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { cn } from "@oneverse/ui/lib/utils";

const MB = 1024 * 1024;
const SIZE_MB = SPEAKER_FILE_LIMITS.bytes / MB;
/** How often a file's slides are asked for while they're made. */
const MAKING_MS = 2500;

/** What draws a file's slides (issue #835): `SpeakerSlidesDialog` in @oneverse/screen, given by the app as this package can't use that one. */
export interface SpeakerSlidesView {
  file: SpeakerFile;
  slides: SpeakerSlides;
  onRight: () => Promise<void>;
  onCorrected: (file: File) => void;
  onClose: () => void;
}

/**
 * Where a speaker without an account sends files for their date (issue #526),
 * in the Oneverse app (and Songverse's when Oneverse isn't deployed): the date,
 * and the files they sent, to add to or take back. A presentation is made
 * into slides (issue #835), which they look at and say are right, or send
 * corrected.
 */
export function SpeakerPage({ token, initial, api, SlidesView }: { token: string; initial: SpeakerUploadPage | null; api: ApiClient; SlidesView: ComponentType<SpeakerSlidesView> }) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(initial);
  const [sending, setSending] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [looking, setLooking] = useState<{ fileId: string; slides: SpeakerSlides } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const making = !sending && !!page?.files.some((file) => file.slides === "making");
  useEffect(() => {
    if (!making) return;
    // The page as it is by then: not one from before a file was sent or taken back.
    let over = false;
    const timer = setInterval(() => {
      api.getSpeakerPage(token).then((now) => !over && setPage(now), () => undefined);
    }, MAKING_MS);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, [api, token, making]);

  if (!page) return <p className="max-w-md text-center text-sm text-muted-foreground" data-testid="speaker-link-over">{t("speakerFiles.over")}</p>;
  const when = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: page.timeZone }).format(new Date(page.startsAt));

  const failed = (error: unknown, name: string) => {
    if (error instanceof ApiError) {
      if (error.code === "SPEAKER_LINK_OVER") {
        setPage(null);
        return "";
      }
      if (error.code === "FILE_TYPE") return t("speakerFiles.errorType", { name });
      if (error.code === "TOO_MANY_FILES") return t("speakerFiles.errorCount", { count: SPEAKER_FILE_LIMITS.files });
      if (error.code === "TEAM_STORAGE_LIMIT_EXCEEDED") return t("speakerFiles.errorRoom");
      if (error.status === 413) return t("speakerFiles.errorSize", { name, size: speakerFileLimit(name) / MB });
    }
    return t("speakerFiles.errorSend", { name });
  };
  // One after the other: a slow connection finishes some rather than none.
  const send = async (files: File[], replaces?: string) => {
    const problems: string[] = [];
    setErrors([]);
    for (const file of files) {
      if (!speakerFileType(file.name)) problems.push(t("speakerFiles.errorType", { name: file.name }));
      else if (file.size > speakerFileLimit(file.name)) problems.push(t("speakerFiles.errorSize", { name: file.name, size: speakerFileLimit(file.name) / MB }));
      else {
        setSending(file.name);
        try {
          setPage(await api.sendSpeakerFile(token, file, file.name, replaces));
        } catch (error) {
          problems.push(failed(error, file.name));
        }
      }
    }
    setSending(null);
    setErrors(problems.filter(Boolean));
  };
  const look = async (file: SpeakerFile) => {
    setErrors([]);
    setOpening(file.id);
    try {
      setLooking({ fileId: file.id, slides: await api.getSpeakerSlides(token, file.id) });
    } catch {
      setErrors([t("speakerFiles.slides.errorOpen")]);
    }
    setOpening(null);
  };
  const lookedAt = looking && page.files.find((file) => file.id === looking.fileId);
  const takeBack = async (file: SpeakerUploadPage["files"][number]) => {
    setErrors([]);
    try {
      setPage(await api.takeBackSpeakerFile(token, file.id));
    } catch (error) {
      setErrors([failed(error, file.filename)].filter(Boolean));
    }
  };

  return (
    <Card className="w-full max-w-lg" data-testid="speaker-page">
      <CardHeader className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{t("speakerFiles.pageTitle")}</h1>
        <p className="font-medium" data-testid="speaker-event">{page.title}</p>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <CalendarDays className="size-4 shrink-0" aria-hidden />
          {when}
        </p>
        <p className="text-sm">{t("speakerFiles.hello", { name: page.name, team: page.team })}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div
          className={cn("flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center", over && "border-primary bg-muted")}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            if (!sending) void send([...event.dataTransfer.files]);
          }}
          data-testid="speaker-drop"
        >
          <input
            ref={picker}
            type="file"
            multiple
            accept={SPEAKER_FILE_ACCEPT}
            className="hidden"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              void send(files);
            }}
            data-testid="speaker-file-input"
          />
          <Button size="lg" disabled={!!sending} onClick={() => picker.current?.click()}>
            <Upload />
            {t("speakerFiles.choose")}
          </Button>
          <p className="text-sm text-muted-foreground" role="status">{sending ? t("speakerFiles.sending", { name: sending }) : t("speakerFiles.orDrop")}</p>
          <p className="text-xs text-muted-foreground">{t("speakerFiles.limits", { size: SIZE_MB, count: SPEAKER_FILE_LIMITS.files })}</p>
        </div>
        {errors.map((error) => (
          <FieldError key={error}>{error}</FieldError>
        ))}
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">{t("speakerFiles.sent")}</h2>
          {page.files.length === 0 ? <p className="text-sm text-muted-foreground">{t("speakerFiles.nothingYet")}</p> : null}
          <ul className="flex flex-col divide-y">
            {page.files.map((file) => (
              <li key={file.id} className="flex flex-wrap items-center gap-x-2 py-2 text-sm" data-testid="speaker-sent-file" data-slides={file.slides} data-checked={!!file.checkedAt}>
                <FileIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate" title={file.filename}>{file.filename}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatBytes(file.sizeBytes)}</span>
                <Button variant="ghost" size="icon" className="size-8" aria-label={t("speakerFiles.takeBack", { name: file.filename })} disabled={!!sending} onClick={() => void takeBack(file)}>
                  <Trash2 />
                </Button>
                {file.slides ? (
                  <div className="flex basis-full flex-wrap items-center justify-between gap-2 pl-6 text-xs text-muted-foreground">
                    <p className="flex min-w-0 flex-1 basis-40 items-center gap-1.5" role="status">
                      {file.slides === "making" ? <Spinner className="size-3.5 shrink-0" /> : file.checkedAt ? <Check className="size-4 shrink-0 text-primary" aria-hidden /> : null}
                      {t(file.slides === "making" ? "speakerFiles.slides.making" : file.slides === "failed" ? "speakerFiles.slides.failed" : file.checkedAt ? "speakerFiles.slides.checked" : "speakerFiles.slides.ready")}
                    </p>
                    {file.slides === "ready" ? (
                      <Button variant={file.checkedAt ? "outline" : "default"} size="sm" disabled={!!sending || opening !== null} onClick={() => void look(file)} data-testid="speaker-see-slides">
                        <Presentation />
                        {t("speakerFiles.slides.see")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
        <p className="text-xs text-muted-foreground">{t("speakerFiles.until")}</p>
        {looking && lookedAt ? (
          <Suspense>
            <SlidesView
              file={lookedAt}
              slides={looking.slides}
              onRight={async () => {
                setPage(await api.checkSpeakerSlides(token, looking.fileId));
                setLooking(null);
              }}
              onCorrected={(file) => {
                setLooking(null);
                void send([file], looking.fileId);
              }}
              onClose={() => setLooking(null)}
            />
          </Suspense>
        ) : null}
      </CardContent>
    </Card>
  );
}
