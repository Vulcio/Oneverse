import { ApiError, SPEAKER_FILE_ACCEPT, SPEAKER_FILE_LIMITS, speakerFileType, type ApiClient, type SpeakerUploadPage } from "@oneverse/core";
import { CalendarDays, Check, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader } from "@oneverse/ui/components/card";
import { FieldError } from "@oneverse/ui/components/field";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { cn } from "@oneverse/ui/lib/utils";

const SIZE_MB = SPEAKER_FILE_LIMITS.bytes / 1024 / 1024;

/**
 * Where a speaker without an account sends files for their date (issue #526),
 * in the Oneverse app (and Songverse's when Oneverse isn't deployed): the date,
 * and the files they sent, to add to or take back.
 */
export function SpeakerPage({ token, initial, api }: { token: string; initial: SpeakerUploadPage | null; api: ApiClient }) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(initial);
  const [sending, setSending] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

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
      if (error.status === 413) return t("speakerFiles.errorSize", { name, size: SIZE_MB });
    }
    return t("speakerFiles.errorSend", { name });
  };
  // One after the other: a slow connection finishes some rather than none.
  const send = async (files: File[]) => {
    const problems: string[] = [];
    setErrors([]);
    for (const file of files) {
      if (!speakerFileType(file.name)) problems.push(t("speakerFiles.errorType", { name: file.name }));
      else if (file.size > SPEAKER_FILE_LIMITS.bytes) problems.push(t("speakerFiles.errorSize", { name: file.name, size: SIZE_MB }));
      else {
        setSending(file.name);
        try {
          setPage(await api.sendSpeakerFile(token, file, file.name));
        } catch (error) {
          problems.push(failed(error, file.name));
        }
      }
    }
    setSending(null);
    setErrors(problems.filter(Boolean));
  };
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
              <li key={file.id} className="flex items-center gap-2 py-2 text-sm" data-testid="speaker-sent-file">
                <Check className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1 truncate" title={file.filename}>{file.filename}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatBytes(file.sizeBytes)}</span>
                <Button variant="ghost" size="icon" className="size-8" aria-label={t("speakerFiles.takeBack", { name: file.filename })} disabled={!!sending} onClick={() => void takeBack(file)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </section>
        <p className="text-xs text-muted-foreground">{t("speakerFiles.until")}</p>
      </CardContent>
    </Card>
  );
}
