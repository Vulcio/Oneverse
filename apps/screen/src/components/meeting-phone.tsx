import { deckSlideFace, entityColor, type DeckSlide, type EntityColor, type PhoneItem, type PhonePlace } from "@oneverse/core";
import { ThemeSwitch } from "@oneverse/app/components/theme-switch";
import { DeckHtmlHere, DeckPressesHeard } from "@oneverse/screen/components/deck-html";
import { DeckPlaysOnline, DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { setlistTitle } from "@oneverse/screen/lib/set-items";
import { useWakeLock } from "@oneverse/screen/lib/wake-lock";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { cn } from "@oneverse/ui/lib/utils";
import { ALargeSmall, ListMusic, Loader2, Radio, Volume2, VolumeX } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { usePhoneFollowing } from "#/lib/phone-following";
import { QuizPhone, Shell } from "./quiz-phone";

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

/** Each song's own colour behind its words: mixed into the page's, so they read as well in the light as in the dark. */
const HUES: Record<EntityColor, string> = { red: "25", orange: "50", amber: "75", lime: "125", green: "150", teal: "185", sky: "230", blue: "260", violet: "295", pink: "350" };

/**
 * A set's public page (issues #818, #933), at the screen app's /m/<code>:
 * the whole set in the manner of a music app's lyrics - large words, each
 * song in its colour - its passages and slides, light or dark, without an
 * account. It's scrolled by hand; when someone presents, it goes along with
 * them until its reader scrolls, and again at a press, and what's coming is
 * left out until it's presented (issue #937).
 */
export function MeetingPhone({ code, signedInName }: { code: string; signedInName: string | null }) {
  const { t } = useTranslation();
  const following = usePhoneFollowing(code);
  useWakeLock();
  if (following.status === "loading") return <Shell><Loader2 className="mx-auto size-8 animate-spin text-muted-foreground" /></Shell>;
  if (following.status === "missing" || following.status === "ended") return <Shell><p className="text-center text-lg text-balance" data-testid={`meeting-${following.status}`}>{t(`screens.meeting.${following.status}`)}</p></Shell>;
  if (following.status !== "following") return <Shell><p className="text-center text-lg" data-testid="meeting-busy">{t(following.status === "full" ? "screens.meeting.full" : "screens.meeting.busy")}</p></Shell>;
  // Played on this page, as with the quiz's own code.
  const quiz = following.at.quiz?.code;
  if (quiz) return <div data-testid="meeting" data-kind="quiz"><QuizPhone key={quiz} code={quiz} signedInName={signedInName} meeting={code} /></div>;
  return <SetPage set={following.set} items={following.items} at={following.at} online={following.online} />;
}

const itemAnchor = (id: string) => `item-${id}`;

function SetPage({ set, items, at, online }: { set: Parameters<typeof setlistTitle>[0]; items: PhoneItem[]; at: PhonePlace; online: boolean }) {
  const { t, i18n } = useTranslation();
  const title = setlistTitle(set, t, i18n.language);
  const main = useRef<HTMLElement>(null);
  const presented = !!at.itemId;
  const { along, goAlong, letGo } = useGoingAlong(main, at, items);
  return (
    <main ref={main} data-phone-page className="min-h-dvh bg-background pb-28 text-foreground" data-testid="meeting" data-kind="set" data-online={online} data-along={presented && along}>
      <header className="sticky top-0 z-10 flex items-center gap-1 border-b bg-background/90 py-1 ps-5 pe-2 backdrop-blur">
        <h1 className="min-w-0 flex-1 truncate font-semibold" data-testid="meeting-title">{title}</h1>
        {!online ? <p role="status" className="shrink-0 text-xs text-warning" data-testid="meeting-offline">{t("screens.quizPhone.offline")}</p> : null}
        {items.length > 1 ? (
          <Contents
            items={items}
            current={at.itemId}
            onPick={(id) => {
              letGo();
              document.getElementById(itemAnchor(id))?.scrollIntoView();
            }}
          />
        ) : null}
        <Reading />
      </header>
      {items.length === 0 && !at.rest ? <p className="px-6 py-24 text-center text-lg text-muted-foreground" data-testid="meeting-empty">{t("screens.meeting.empty")}</p> : null}
      {items.map((item) => (
        <Item key={item.id} item={item} at={at.itemId === item.id ? at : null} elsewhere={presented && along && at.itemId !== item.id} />
      ))}
      {at.rest ? <p className="px-6 py-10 text-center text-sm text-balance text-muted-foreground" data-testid="meeting-rest">{t("screens.meeting.rest")}</p> : null}
      {presented && !along ? (
        <div className="fixed inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-10 flex justify-center">
          <Button size="lg" className="h-12 rounded-full px-6 text-base shadow-lg" onClick={goAlong} data-testid="meeting-along">
            <Radio />
            {t("screens.meeting.along")}
          </Button>
        </div>
      ) : null}
    </main>
  );
}

/** Whether the page goes along with what's presented: until it's scrolled by hand, and again when asked. */
function useGoingAlong(main: RefObject<HTMLElement | null>, at: PhonePlace, items: PhoneItem[]) {
  const [along, setAlong] = useState(true);
  const calm = useReducedMotion();
  const size = textSize.use();
  const presented = !!at.itemId;
  const place = JSON.stringify([at.itemId, at.slide, at.slideId, at.line]);
  const arrived = useRef(false);
  const letGo = useCallback(() => setAlong(false), []);

  useEffect(() => {
    if (!presented) {
      // Nobody presents: whoever starts next is followed.
      setAlong(true);
      return;
    }
    const page = main.current;
    if (!page) return;
    const keys = (event: KeyboardEvent) => ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key) && page.contains(event.target as Node) && !(event.target as HTMLElement).closest("button") && letGo();
    const bar = (event: MouseEvent) => event.clientX >= document.documentElement.clientWidth && letGo();
    page.addEventListener("wheel", letGo, { passive: true });
    page.addEventListener("touchmove", letGo, { passive: true });
    window.addEventListener("keydown", keys);
    window.addEventListener("mousedown", bar);
    return () => {
      page.removeEventListener("wheel", letGo);
      page.removeEventListener("touchmove", letGo);
      window.removeEventListener("keydown", keys);
      window.removeEventListener("mousedown", bar);
    };
  }, [main, presented, letGo]);

  useEffect(() => {
    if (!presented || !along) return;
    const now = main.current?.querySelector<HTMLElement>('[aria-current="true"]') ?? main.current?.querySelector<HTMLElement>('[data-now="true"]');
    if (!now) return;
    // Opened in the middle of a song: there at once, then gently from line to line.
    now.scrollIntoView({ block: now.offsetHeight > window.innerHeight * 0.7 ? "start" : "center", behavior: calm || !arrived.current ? "instant" : "smooth" });
    arrived.current = true;
  }, [main, presented, along, place, items, size, calm]);

  return { along, goAlong: useCallback(() => setAlong(true), []), letGo };
}

/** One of the set's items; `at`: where what's presented is on it, null when it's not. */
const Item = memo(function Item({ item, at, elsewhere }: { item: PhoneItem; at: PhonePlace | null; /** The page follows something else: this one steps back. */ elsewhere: boolean }) {
  const { t } = useTranslation();
  return (
    <section
      id={itemAnchor(item.id)}
      className={cn("scroll-mt-14 px-6 py-10 transition-opacity duration-300 motion-reduce:transition-none", elsewhere && "opacity-60", item.kind === "words" && "phone-tint")}
      style={item.kind === "words" ? ({ "--phone-hue": HUES[entityColor(null, item.title ?? "")] } as CSSProperties) : undefined}
      data-testid="meeting-item"
      data-kind={item.kind}
      data-now={!!at}
    >
      <div className="mx-auto w-full max-w-2xl space-y-6">
        {item.title ? <h2 className="text-sm font-semibold text-balance opacity-80">{item.title}</h2> : null}
        {item.kind === "words" ? <Words item={item} at={at} /> : null}
        {item.kind === "slides" ? <Slides item={item} at={at} /> : null}
        {item.kind === "quiz" ? <p className="text-lg font-medium" data-testid="meeting-quiz">{t("screens.meeting.quiz")}</p> : null}
      </div>
    </section>
  );
});

function Words({ item, at }: { item: Extract<PhoneItem, { kind: "words" }>; at: PhonePlace | null }) {
  const { t } = useTranslation();
  const size = textSize.use();
  const some = item.slides.some((slide) => slide.lines.length > 0);
  return (
    <>
      <div className={cn("space-y-[0.9em] leading-[1.2] font-bold tracking-tight", WORDS[size])} data-testid="meeting-words" data-size={size}>
        {!some ? <p className="text-base font-medium opacity-70">{t("screens.meeting.noWords")}</p> : null}
        {some ? item.slides.map((slide, index) => {
          const on = at?.slide === index;
          // Its section's name once, over the first of its slides.
          const named = slide.label && slide.label !== item.title && slide.label !== item.slides[index - 1]?.label;
          return (
            <div key={index} className="space-y-[0.45em]" aria-current={(on && at?.line === undefined) || undefined} data-testid="meeting-lines">
              {named ? <p className="text-sm font-semibold tracking-normal opacity-70">{slide.label}</p> : null}
              {slide.lines.length === 0 ? <p className="text-[0.7em] opacity-60">♪</p> : null}
              {slide.lines.map((text, line) => (
                // The words on stand out, or the line sung alone; with nothing presented, they all do.
                <p key={line} className={cn("whitespace-pre-line transition-opacity duration-300 motion-reduce:transition-none", at?.slide !== undefined && !(on && (at.line === undefined || at.line === line)) && "opacity-55")} aria-current={(on && at?.line === line) || undefined}>
                  <Numbered text={text} numbers={slide.numbers?.filter((one) => one.line === line) ?? []} />
                </p>
              ))}
            </div>
          );
        }) : null}
      </div>
      {item.credit.length > 0 ? <footer className="text-xs opacity-80" data-testid="meeting-credit">{item.credit.join(" · ")}</footer> : null}
    </>
  );
}

/** A passage's line, its verse numbers small and raised. */
function Numbered({ text, numbers }: { text: string; numbers: { from: number; to: number }[] }) {
  if (numbers.length === 0) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const number of numbers) {
    parts.push(text.slice(from, number.from), <sup key={number.from} className="me-[0.15em] text-[0.55em] font-normal opacity-70">{text.slice(number.from, number.to)}</sup>);
    from = number.to;
  }
  return <>{parts}{text.slice(from)}</>;
}

/** A presentation's slides, one under the other, each as wide as the phone; the one presented plays as on a screen. */
function Slides({ item, at }: { item: Extract<PhoneItem, { kind: "slides" }>; at: PhonePlace | null }) {
  return (
    <div className="-mx-6 space-y-3 sm:mx-0">
      {item.document.slides.map((slide) => <Slide key={slide.id} item={item} slide={slide} at={at?.slideId === slide.id ? at : null} />)}
    </div>
  );
}

function Slide({ item, slide, at }: { item: Extract<PhoneItem, { kind: "slides" }>; slide: DeckSlide; at: PhonePlace | null }) {
  const { t } = useTranslation();
  const [sound, setSound] = useState(false);
  const calm = useReducedMotion();
  const { width, height } = item.document.size;
  const [box, near] = useNear();
  const actsKey = JSON.stringify(at?.acts ?? []);
  const control = useMemo(() => ({ acts: JSON.parse(actsKey) as NonNullable<PhonePlace["acts"]> }), [actsKey]);
  const look = useMemo(() => ({ files: item.files, brand: item.brand, passages: item.passages, calendars: item.calendars }), [item]);
  const deck = useMemo(() => ({ size: item.document.size, fonts: item.document.fonts }), [item]);
  const sounds = !!at && slide.elements.some((element) => element.kind === "sound" || element.kind === "youtube" || (element.kind === "video" && !element.muted));
  return (
    <div className="flex flex-col items-center gap-3" data-testid="meeting-slide" data-slide={slide.id} data-step={at?.step ?? 0} aria-current={!!at || undefined}>
      <div ref={box} className={cn("relative w-full overflow-hidden bg-black", at && "outline-3 outline-foreground")} style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc((100dvh - 7rem) * ${width / height})` }}>
        {near || at ? (
          <DeckPlaysOnline.Provider value={sound}>
            <DeckHtmlHere.Provider value={control}>
              <DeckPressesHeard slideId={slide.id} presenting={at}>
                {/* Followed, it plays; read, it's still, with everything it ends up showing. */}
                <DeckSlideView key={at ? "on" : "still"} className="absolute inset-0" deck={deck} slide={slide} look={look} step={at ? (at.step ?? 0) : deckSlideFace(slide)} animate={!!at && !calm} />
              </DeckPressesHeard>
            </DeckHtmlHere.Provider>
          </DeckPlaysOnline.Provider>
        ) : null}
      </div>
      {sounds ? (
        <Button variant="outline" aria-pressed={sound} onClick={() => setSound(!sound)} data-testid="meeting-sound">
          {sound ? <VolumeX /> : <Volume2 />}
          {t(sound ? "screens.meeting.soundOff" : "screens.meeting.soundOn")}
        </Button>
      ) : null}
    </div>
  );
}

/** Whether something is on the screen or about to be: a long presentation's slides aren't all drawn on a phone at once. */
function useNear() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { rootMargin: "100% 0px" });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, []);
  return [ref, near] as const;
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

/** What's in the set, to go straight to. */
function Contents({ items, current, onPick }: { items: PhoneItem[]; current: string | undefined; onPick: (id: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="icon" className="size-11" aria-label={t("screens.meeting.contents")} title={t("screens.meeting.contents")} data-testid="meeting-contents" />}>
        <ListMusic />
      </PopoverTrigger>
      {/* Focus goes nowhere on closing: the page has moved. */}
      <PopoverContent align="end" className="max-h-[70dvh] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto p-1" finalFocus={false}>
        <ol>
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
                onClick={() => {
                  setOpen(false);
                  onPick(item.id);
                }}
                aria-current={item.id === current || undefined}
              >
                <span className="min-w-0 flex-1 truncate">{item.title || t("screens.meeting.untitled")}</span>
                {item.id === current ? <Radio className="size-4 shrink-0" aria-hidden /> : null}
              </button>
            </li>
          ))}
        </ol>
      </PopoverContent>
    </Popover>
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
