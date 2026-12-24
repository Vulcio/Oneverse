import { type PhoneContent, type PhonePlace } from "@oneverse/core";
import { ThemeSwitch } from "@oneverse/app/components/theme-switch";
import { DeckHtmlHere, DeckPressesHeard } from "@oneverse/screen/components/deck-html";
import { DeckPlaysOnline, DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { setlistTitle } from "@oneverse/screen/lib/set-items";
import { useWakeLock } from "@oneverse/screen/lib/wake-lock";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { cn } from "@oneverse/ui/lib/utils";
import { ALargeSmall, Loader2, Volume2, VolumeX } from "lucide-react";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePhoneFollowing } from "#/lib/phone-following";
import { CodeForm, QuizPhone, Shell } from "./quiz-phone";

/** The words' size, kept on the phone: in rem, so the phone's own text size counts too. */
const SIZES = ["small", "medium", "large"] as const;
type Size = (typeof SIZES)[number];
const WORDS: Record<Size, string> = { small: "text-xl", medium: "text-[1.75rem]", large: "text-4xl" };
const SAMPLE: Record<Size, string> = { small: "text-sm", medium: "text-lg", large: "text-2xl" };
const textSize = createDeviceStore<Size>("oneverse.phoneTextSize", {
  fallback: "medium",
  parse: (raw) => SIZES.find((one) => one === raw) ?? "medium",
  format: (size) => size,
});

/**
 * A meeting on a phone (issue #818), at the screen app's /m/<code>: what
 * would be on the big screen, on a plain page - the words on now, a
 * presentation's slide, a quiz to answer - light or dark. No account, and
 * nothing to press: it follows whoever presents.
 */
export function MeetingPhone({ code, signedInName }: { code: string; signedInName: string | null }) {
  const { t, i18n } = useTranslation();
  const following = usePhoneFollowing(code);
  useWakeLock();
  if (following.status === "loading") return <Shell><Loader2 className="mx-auto size-8 animate-spin text-muted-foreground" /></Shell>;
  if (following.status === "missing") return <Shell><p className="text-center text-lg" data-testid="meeting-missing">{t("screens.meeting.missing")}</p><CodeForm label={t("screens.meeting.code")} /></Shell>;
  if (following.status !== "following") return <Shell><p className="text-center text-lg" data-testid="meeting-busy">{t(following.status === "full" ? "screens.meeting.full" : "screens.meeting.busy")}</p></Shell>;
  const { content, at, online } = following;
  const title = setlistTitle(following.set, t, i18n.language);
  // Its own page, as with the quiz's code.
  if (content.kind === "quiz" && content.code) return <div data-testid="meeting" data-kind="quiz"><QuizPhone key={content.code} code={content.code} signedInName={signedInName} meeting={code} /></div>;
  return (
    <main data-phone-page className="flex min-h-dvh flex-col bg-background text-foreground" data-testid="meeting" data-kind={content.kind} data-online={online}>
      <header className="flex items-center gap-3 px-5 pt-3">
        <h1 className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{content.kind === "words" || content.kind === "slide" ? title : null}</h1>
        <Reading />
      </header>
      {!online ? <p role="status" className="px-5 text-xs text-warning" data-testid="meeting-offline">{t("screens.quizPhone.offline")}</p> : null}
      <div className="flex flex-1 flex-col" aria-live="polite">
        {content.kind === "words" ? <Words content={content} line={at.line} /> : null}
        {content.kind === "slide" ? <Slide content={content} at={at} /> : null}
        {content.kind === "waiting" || content.kind === "quiz" ? <Note testId="meeting-waiting" title={title}>{t("screens.meeting.waiting")}</Note> : null}
        {content.kind === "ended" ? <Note testId="meeting-ended" title={t("screens.meeting.ended")}>{t("screens.meeting.endedHint")}</Note> : null}
      </div>
    </main>
  );
}

function Note({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <div className="m-auto max-w-sm space-y-2 px-6 pb-16 text-center" data-testid={testId}>
      <p className="text-2xl font-semibold text-balance">{title}</p>
      <p className="text-muted-foreground">{children}</p>
    </div>
  );
}

function Words({ content, line }: { content: Extract<PhoneContent, { kind: "words" }>; line: number | undefined }) {
  const { t } = useTranslation();
  const size = textSize.use();
  return (
    <article className="flex flex-1 flex-col gap-6 px-6 pt-6 pb-8">
      <div className="space-y-0.5">
        {content.title ? <h2 className="font-semibold text-balance">{content.title}</h2> : null}
        {content.label && content.label !== content.title ? <p className="text-sm text-muted-foreground" data-testid="meeting-label">{content.label}</p> : null}
      </div>
      <div className={cn("my-auto w-full max-w-2xl space-y-[0.35em] self-center leading-snug font-medium", WORDS[size])} data-testid="meeting-words" data-size={size}>
        {content.lines.length === 0 ? <p className="text-base text-muted-foreground">{t("screens.meeting.noWords")}</p> : null}
        {content.lines.map((text, index) => (
          // The line sung stands out; without one, they all do.
          <p key={index} className={cn("whitespace-pre-line transition-opacity duration-200 motion-reduce:transition-none", line !== undefined && line !== index && "opacity-55")} aria-current={line === index || undefined}>
            <Numbered text={text} numbers={content.numbers?.filter((one) => one.line === index) ?? []} />
          </p>
        ))}
      </div>
      {content.credit.length > 0 ? <footer className="text-xs text-muted-foreground" data-testid="meeting-credit">{content.credit.join(" · ")}</footer> : null}
    </article>
  );
}

/** A passage's line, its verse numbers small and raised. */
function Numbered({ text, numbers }: { text: string; numbers: { from: number; to: number }[] }) {
  if (numbers.length === 0) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const number of numbers) {
    parts.push(text.slice(from, number.from), <sup key={number.from} className="me-[0.15em] text-[0.55em] font-normal text-muted-foreground">{text.slice(number.from, number.to)}</sup>);
    from = number.to;
  }
  return <>{parts}{text.slice(from)}</>;
}

/** A presentation's slide, as wide as the phone (as high, held sideways): drawn as on a screen, its videos silent until the sound is asked for. */
function Slide({ content, at }: { content: Extract<PhoneContent, { kind: "slide" }>; at: PhonePlace }) {
  const { t } = useTranslation();
  const [sound, setSound] = useState(false);
  const calm = useReducedMotion();
  const slide = content.document.slides[0]!;
  const { width, height } = content.document.size;
  const actsKey = JSON.stringify(at.acts ?? []);
  const control = useMemo(() => ({ acts: JSON.parse(actsKey) as NonNullable<PhonePlace["acts"]> }), [actsKey]);
  const look = useMemo(() => ({ files: content.files, brand: content.brand, passages: content.passages, calendars: content.calendars }), [content]);
  const sounds = slide.elements.some((element) => element.kind === "sound" || element.kind === "youtube" || (element.kind === "video" && !element.muted));
  return (
    <div className="m-auto flex w-full flex-col items-center gap-3 py-4" data-testid="meeting-slide" data-slide={slide.id} data-step={at.step ?? 0}>
      <div className="relative w-full overflow-hidden bg-black" style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc((100dvh - 7rem) * ${width / height})` }}>
        <DeckPlaysOnline.Provider value={sound}>
          <DeckHtmlHere.Provider value={control}>
            <DeckPressesHeard slideId={slide.id} presenting={at}>
              <DeckSlideView key={slide.id} className="absolute inset-0" deck={content.document} slide={slide} look={look} step={at.step ?? 0} animate={!calm} />
            </DeckPressesHeard>
          </DeckHtmlHere.Provider>
        </DeckPlaysOnline.Provider>
      </div>
      {sounds ? (
        <Button variant="outline" aria-pressed={sound} onClick={() => setSound(!sound)} data-testid="meeting-sound">
          {sound ? <VolumeX /> : <Volume2 />}
          {t(sound ? "screens.meeting.soundOff" : "screens.meeting.soundOn")}
        </Button>
      ) : null}
      {width > height ? <p className="px-6 text-center text-xs text-muted-foreground landscape:hidden">{t("screens.meeting.turn")}</p> : null}
    </div>
  );
}

const CALM = "(prefers-reduced-motion: reduce)";
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(CALM);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(CALM).matches,
    () => false,
  );
}

/** How it reads: the words' size, light or dark. */
function Reading() {
  const { t } = useTranslation();
  const size = textSize.use();
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon" className="size-11" aria-label={t("screens.meeting.reading")} title={t("screens.meeting.reading")} data-testid="meeting-reading" />}>
        <ALargeSmall />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto space-y-3">
        <div role="radiogroup" aria-label={t("screens.meeting.size")} className="flex items-center gap-1">
          {SIZES.map((one) => (
            <button
              key={one}
              type="button"
              role="radio"
              aria-checked={one === size}
              aria-label={t(`screens.meeting.sizes.${one}`)}
              onClick={() => textSize.set(one)}
              className={cn("grid size-11 place-items-center rounded-md leading-none font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50", SAMPLE[one], one === size && "bg-accent text-accent-foreground")}
              data-testid={`meeting-size-${one}`}
            >
              A
            </button>
          ))}
        </div>
        <ThemeSwitch className="w-full justify-between [&_button]:h-10 [&_button]:flex-1" />
      </PopoverContent>
    </Popover>
  );
}
