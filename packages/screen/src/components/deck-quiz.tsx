import { QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, quizSampleCounts, quizStep, type DeckElement, type DeckQuizzes, type DeckSlide, type QuizFileView, type QuizQuestion, type QuizRunView, type QuizStepPhase } from "@oneverse/core";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { renderSVG } from "uqr";

/** What a Quiz slide's step shows (issue #649): its question, asked or with its results; null for a slide without its quiz. */
export interface QuizShown {
  /** The quiz's name: what the join step shows. */
  name: string;
  question: QuizQuestion;
  index: number;
  total: number;
  /** People joining (the first step, issue #700), the question asked, or its results. */
  phase: QuizStepPhase;
  /** Each choice's answers: the run's when it's played with phones; without one, samples (`quizSampleCounts`). */
  counts: number[];
  sample: boolean;
  /** The run it's played with (issue #700): where to join, its time, how many are in. */
  run: { code: string; joinUrl: string; closesAt: number | null; offset: number; participants: number; answered: number } | null;
  /** The question's picture, sound or video (issue #700), with its address; null without one. */
  media: (QuizFileView & { fit: "contain" | "cover" }) | null;
}

export const QuizHere = createContext<QuizShown | null>(null);

/**
 * The question a Quiz slide shows at a step (the first, asked, in the editor), from the quizzes sent with its deck,
 * with the answers of the run it's played with (`runs`, by quiz, issue #700) when there's one.
 */
export function useQuizShown(slide: DeckSlide, quizzes: DeckQuizzes | undefined, step: number | undefined, runs?: Record<string, QuizRunView>): QuizShown | null {
  const quiz = slide.quiz ? quizzes?.[slide.quiz.quizId] : null;
  const run = slide.quiz ? runs?.[slide.quiz.quizId] : undefined;
  return useMemo(() => {
    if (!quiz) return null;
    const at = quizStep(quiz.document, step ?? 1);
    if (!at) return null;
    const file = at.question.media ? quiz.files?.find((one) => one.id === at.question.media!.file) : undefined;
    const live = run && run.question?.id === at.question.id && run.counts ? run.counts : null;
    return {
      ...at,
      name: quiz.name,
      total: quiz.document.questions.length,
      counts: live ?? (run ? at.question.choices.map(() => 0) : quizSampleCounts(at.question)),
      sample: !run,
      media: file ? { ...file, fit: at.question.media!.fit } : null,
      run: run ? { code: run.code, joinUrl: run.joinUrl, closesAt: run.question?.id === at.question.id ? run.closesAt : null, offset: clockOffset(run), participants: run.participants, answered: run.question?.id === at.question.id ? run.answered : 0 } : null,
    };
  }, [quiz, step, run]);
}

/** How far the server's clock is ahead of the device's, as of when a run was read (its first sight, not each draw). */
const offsets = new WeakMap<QuizRunView, number>();
function clockOffset(run: QuizRunView): number {
  if (!offsets.has(run)) offsets.set(run, run.now - Date.now());
  return offsets.get(run)!;
}

type QuizElement = Extract<DeckElement, { kind: "question" | "choices" | "join" | "countdown" | "media" }>;

/**
 * A Quiz slide's parts (issue #649), drawn from the question its step shows:
 * the question's words, its choices (then how many chose each, the right
 * ones marked), how to join, and its time. Without a quiz (the editor before
 * one is chosen) they say what goes there, faded; on a screen, nothing.
 */
export function DeckQuizElement({ element, place, text, color, placeholders, plays }: { element: QuizElement; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; placeholders: boolean; /** A sound or a video plays (a screen, Play), rather than standing still (the editor, a thumbnail). */ plays: boolean }) {
  const shown = useContext(QuizHere);
  const { t } = useTranslation();
  if (element.kind === "question") {
    const words = (shown?.phase === "join" ? shown.name : shown?.question.prompt) || (placeholders ? t(shown ? "screens.quizSlide.question" : "screens.quizSlide.noQuiz") : "");
    if (!words) return null;
    return (
      <div
        style={{ ...place, ...text(element.font), display: "flex", flexDirection: "column", justifyContent: element.valign === "middle" ? "center" : element.valign === "bottom" ? "flex-end" : "flex-start", textAlign: element.align, fontSize: element.size, fontWeight: element.bold ? 700 : undefined, lineHeight: 1.2, color: color(element.color), overflowWrap: "break-word", opacity: (shown?.phase === "join" ? shown.name : shown?.question.prompt) ? undefined : 0.45 }}
        data-element="question"
      >
        <p style={{ margin: 0 }}>{words}</p>
      </div>
    );
  }
  if (element.kind === "media") return <Media element={element} place={place} shown={shown} placeholders={placeholders} plays={plays} />;
  if (element.kind === "choices") return <Choices element={element} place={place} text={text} color={color} placeholders={placeholders} shown={shown} />;
  if (element.kind === "countdown") return <Countdown element={element} place={place} text={text} color={color} placeholders={placeholders} shown={shown} />;
  if (shown?.run) return <Join element={element} place={place} color={color} label={t("screens.quizSlide.join")} run={shown.run} joined={t("screens.quizSlide.joined", { count: shown.run.participants })} />;
  return placeholders ? <Join element={element} place={place} color={color} label={t("screens.quizSlide.join")} run={null} joined="" /> : null;
}

/** A question's time: the run's seconds left while it's asked (by the server's clock), else how long it's given. */
function Countdown({ element, place, text, color, placeholders, shown }: { element: Extract<DeckElement, { kind: "countdown" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; placeholders: boolean; shown: QuizShown | null }) {
  const closesAt = shown?.phase === "asking" ? (shown.run?.closesAt ?? null) : null;
  // Redrawn a few times a second while it runs; the time read as it's drawn.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!closesAt) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 250);
    return () => clearInterval(timer);
  }, [closesAt]);
  const now = Date.now();
  const given = shown?.phase === "asking" ? shown.question.seconds : undefined;
  const seconds = closesAt ? Math.max(0, Math.ceil((closesAt - (now + (shown?.run?.offset ?? 0))) / 1000)) : given;
  if (seconds === undefined && !(placeholders && !shown)) return null;
  return (
    <div style={{ ...place, ...text(element.font), display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", fontSize: element.size, fontWeight: 700, color: color(element.color), background: color(element.fill), fontVariantNumeric: "tabular-nums", opacity: seconds !== undefined ? undefined : 0.45 }} data-element="countdown" data-seconds={seconds}>
      {seconds ?? 20}
    </div>
  );
}

function Choices({ element, place, text, color, placeholders, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; placeholders: boolean; shown: QuizShown | null }) {
  const { t } = useTranslation();
  if (shown?.phase === "join") return null;
  const question = shown?.question;
  if (question?.kind === "text") {
    if (!placeholders) return null;
    return (
      <div style={{ ...place, ...text(element.font), display: "flex", alignItems: "center", justifyContent: "center", border: `3px dashed ${color(element.color) ?? "#fff"}`, borderRadius: element.radius, fontSize: element.size, color: color(element.color), opacity: 0.45, textAlign: "center" }} data-element="choices">
        {t("screens.quizSlide.words")}
      </div>
    );
  }
  const choices = question ? question.choices.map((choice) => ({ text: choice.text, correct: !!choice.correct })) : placeholders ? QUIZ_CHOICE_LETTERS.slice(0, 4).map((letter) => ({ text: t("screens.quizSlide.choice", { letter }), correct: false })) : [];
  if (!choices.length) return null;
  const results = shown?.phase === "results";
  const counts = shown?.counts ?? [];
  const most = Math.max(1, ...counts);
  const scored = choices.some((choice) => choice.correct);
  // Two columns of tiles while asking; a bar each, side by side, for the results.
  const columns = results ? choices.length : choices.length > 4 ? 3 : 2;
  const rows = Math.ceil(choices.length / columns);
  return (
    <div style={{ ...place, ...text(element.font), display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`, gap: element.gap, fontSize: element.size, color: color(element.color), opacity: question ? undefined : 0.45 }} data-element="choices" data-phase={shown?.phase}>
      {choices.map((choice, index) => {
        const tile = QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length];
        const letter = QUIZ_CHOICE_LETTERS[index];
        const faded = results && scored && !choice.correct;
        if (results) {
          const count = counts[index] ?? 0;
          return (
            <div key={index} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "stretch", minHeight: 0, opacity: faded ? 0.45 : undefined }} data-choice={letter} data-correct={choice.correct || undefined}>
              <div style={{ textAlign: "center", fontWeight: 700, fontVariantNumeric: "tabular-nums" }} data-count={count}>
                {choice.correct ? "✓ " : ""}
                {count}
              </div>
              <div style={{ flex: `0 1 ${(count / most) * 100}%`, minHeight: element.size * 0.3, background: tile, borderRadius: `${element.radius}px ${element.radius}px 0 0`, marginTop: element.size * 0.2 }} />
              <div style={{ display: "flex", alignItems: "center", gap: element.size * 0.3, padding: `${element.size * 0.3}px 0 0`, fontSize: "0.7em", lineHeight: 1.15, overflow: "hidden" }}>
                <Letter letter={letter} color={tile} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{choice.text}</span>
              </div>
            </div>
          );
        }
        return (
          <div key={index} style={{ display: "flex", alignItems: "center", gap: element.size * 0.5, padding: `0 ${element.size * 0.6}px`, background: tile, borderRadius: element.radius, minHeight: 0, overflow: "hidden", lineHeight: 1.15 }} data-choice={letter}>
            <Letter letter={letter} color={tile} />
            <span style={{ overflowWrap: "break-word", minWidth: 0 }}>{choice.text}</span>
          </div>
        );
      })}
      {results && shown?.sample && placeholders ? <span style={{ position: "absolute", right: 0, top: 0, transform: "translateY(-120%)", fontSize: "0.5em", opacity: 0.6 }}>{t("screens.quizSlide.sample")}</span> : null}
    </div>
  );
}

/** A choice's letter, in a white disc of its colour: told apart without its colour. */
function Letter({ letter, color }: { letter: string | undefined; color: string | undefined }) {
  return (
    <span style={{ flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", width: "1.6em", height: "1.6em", borderRadius: "50%", background: "#ffffff", color, fontWeight: 800, fontSize: "0.8em" }} aria-hidden>
      {letter}
    </span>
  );
}

/** How to join (issue #649): the run's address as a QR code, its code and how many are in (issue #700); without a run, a faded sample in the editor. */
function Join({ element, place, color, label, run, joined }: { element: Extract<DeckElement, { kind: "join" }>; place: CSSProperties; color: (value: string | undefined) => string | undefined; label: string; run: QuizShown["run"]; joined: string }) {
  const address = run?.joinUrl ?? "https://oneverse.top";
  const svg = useMemo(() => renderSVG(address, { pixelSize: 8, whiteColor: "#ffffff", blackColor: "#000000" }), [address]);
  const size = Math.min(Number(place.width) || 0, Number(place.height) || 0);
  return (
    <div style={{ ...place, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: size * 0.04, background: color(element.fill), borderRadius: size * 0.06, color: color(element.color), opacity: run ? undefined : 0.45 }} data-element="join" data-empty={run ? undefined : ""} data-code={run?.code}>
      <div style={{ width: size * 0.58, height: size * 0.58, padding: size * 0.03, background: "#ffffff", borderRadius: size * 0.04 }} dangerouslySetInnerHTML={{ __html: svg.replace("<svg", '<svg width="100%" height="100%"') }} />
      <div style={{ font: `600 ${Math.max(10, size * 0.075)}px/1.1 system-ui, sans-serif`, textAlign: "center" }}>{run ? address.replace(/^https?:\/\//, "").replace(/\/[^/]*$/, "") : label}</div>
      <div style={{ font: `800 ${Math.max(12, size * 0.12)}px/1 ui-monospace, monospace`, letterSpacing: "0.15em" }}>{run?.code ?? "••••••"}</div>
      {run ? <div style={{ font: `500 ${Math.max(9, size * 0.06)}px/1 system-ui, sans-serif`, opacity: 0.8 }} data-joined={run.participants}>{joined}</div> : null}
    </div>
  );
}

/**
 * A question's picture, sound or video (issue #700), in the Quiz slide's place for one: a picture or a video drawn
 * whole or filling it, a sound as a speaker. A sound or a video plays while the question is asked, once, from the
 * start; with its results it stops. A question without one leaves the place to the choices.
 */
function Media({ element, place, shown, placeholders, plays }: { element: Extract<DeckElement, { kind: "media" }>; place: CSSProperties; shown: QuizShown | null; placeholders: boolean; plays: boolean }) {
  const media = shown?.phase === "join" ? null : (shown?.media ?? null);
  const playing = plays && shown?.phase === "asking";
  const sound = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  useEffect(() => {
    const element = sound.current;
    if (!element) return;
    if (playing) void element.play().catch(() => undefined);
    else element.pause();
  }, [playing, media?.id]);
  if (!media) {
    if (!placeholders || shown) return null;
    return <div style={{ ...place, border: "3px dashed rgba(255,255,255,0.45)", borderRadius: element.radius, opacity: 0.6 }} data-element="media" data-empty="" />;
  }
  const box: CSSProperties = { ...place, borderRadius: element.radius, overflow: "hidden" };
  if (media.kind === "picture") return <img src={media.url} alt="" draggable={false} style={{ ...box, objectFit: media.fit, maxWidth: "none" }} data-element="media" data-kind="picture" />;
  if (media.kind === "video")
    return <video key={media.id} ref={(node) => void (sound.current = node)} src={media.url} muted={!plays} playsInline preload="auto" style={{ ...box, objectFit: media.fit, maxWidth: "none", background: "#000" }} data-element="media" data-kind="video" data-playing={playing || undefined} />;
  const size = Math.min(Number(place.width) || 0, Number(place.height) || 0);
  return (
    <div style={{ ...box, display: "flex", alignItems: "center", justifyContent: "center" }} data-element="media" data-kind="audio" data-playing={playing || undefined}>
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M19 5a10 10 0 0 1 0 14" />
      </svg>
      <audio key={media.id} ref={(node) => void (sound.current = node)} src={media.url} preload="auto" />
    </div>
  );
}
