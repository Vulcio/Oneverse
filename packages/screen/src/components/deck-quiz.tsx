import { QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, quizSampleAnswers, quizSampleCloud, quizSampleStandings, quizSampleCounts, quizShuffled, quizStep, type DeckElement, type DeckQuizzes, type DeckSlide, type QuizFileView, type QuizQuestion, type QuizRunView, type QuizStepPhase } from "@oneverse/core";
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
  run: { code: string; joinUrl: string; closesAt: number | null; offset: number; participants: number; answered: number; /** Nobody new gets in (issue #783). */ joiningClosed: boolean; /** Paused (issue #714): the time left, standing still. */ paused: { left: number | null } | null } | null;
  /** The question's picture, sound or video (issue #700), with its address; null without one. */
  media: (QuizFileView & { fit: "contain" | "cover" }) | null;
  /** A Slider's numbers and a Pin answer's spots answered, and how many got it right (issue #702): the run's, or samples. */
  values: number[];
  pins: { x: number; y: number }[];
  right: number;
  /** The best scores, best first (issue #711): the run's, or samples; for the leaderboard and the podium. */
  standings: { name: string; score: number }[];
  /** A Word cloud's words (issue #713), counted however they're written: the run's, or samples. */
  cloud: { word: string; count: number }[];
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
    const here = run && run.question?.id === at.question.id ? run : null;
    const live = here?.counts ?? null;
    const sample = run ? null : quizSampleAnswers(at.question);
    return {
      values: here?.values ?? sample?.values ?? [],
      pins: here?.pins ?? sample?.pins ?? [],
      right: here?.right ?? sample?.right ?? 0,
      cloud: here?.cloud ?? (run ? [] : quizSampleCloud(at.question.id)),
      standings: run ? (run.standings ?? []) : quizSampleStandings(`${at.question.id}:${at.phase}`),
      ...at,
      name: quiz.name,
      total: quiz.document.questions.length,
      counts: live ?? (run ? at.question.choices.map(() => 0) : quizSampleCounts(at.question)),
      sample: !run,
      media: file ? { ...file, fit: at.question.media!.fit } : null,
      run: run ? { code: run.code, joinUrl: run.joinUrl, closesAt: run.question?.id === at.question.id ? run.closesAt : null, offset: clockOffset(run), participants: run.participants, joiningClosed: !!run.joiningClosed, answered: run.question?.id === at.question.id ? run.answered : 0, paused: run.question?.id === at.question.id ? (run.paused ?? null) : null } : null,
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
    const heading = shown?.phase === "join" ? shown.name : shown?.phase === "leaderboard" ? t("screens.quizSlide.leaderboard") : shown?.phase === "podium" ? t("screens.quizSlide.podium") : shown?.question.prompt;
    const words = heading || (placeholders ? t(shown ? "screens.quizSlide.question" : "screens.quizSlide.noQuiz") : "");
    if (!words) return null;
    return (
      <div
        style={{ ...place, ...text(element.font), display: "flex", flexDirection: "column", justifyContent: element.valign === "middle" ? "center" : element.valign === "bottom" ? "flex-end" : "flex-start", textAlign: element.align, fontSize: element.size, fontWeight: element.bold ? 700 : undefined, lineHeight: 1.2, color: color(element.color), overflowWrap: "break-word", opacity: heading ? undefined : 0.45 }}
        data-element="question"
        data-phase={shown?.phase}
      >
        <p style={{ margin: 0 }}>{words}</p>
      </div>
    );
  }
  if (element.kind === "media") return <Media element={element} place={place} shown={shown} placeholders={placeholders} plays={plays} />;
  if (element.kind === "choices") return <Choices element={element} place={place} text={text} color={color} placeholders={placeholders} shown={shown} />;
  if (element.kind === "countdown") return <Countdown element={element} place={place} text={text} color={color} placeholders={placeholders} shown={shown} />;
  if (shown?.run) return <Join element={element} place={place} color={color} label={t("screens.quizSlide.join")} closed={t("screens.quizSlide.closed")} run={shown.run} joined={t("screens.quizSlide.joined", { count: shown.run.participants })} />;
  return placeholders ? <Join element={element} place={place} color={color} label={t("screens.quizSlide.join")} closed="" run={null} joined="" /> : null;
}

/** A question's time: the run's seconds left while it's asked (by the server's clock), else how long it's given. */
function Countdown({ element, place, text, color, placeholders, shown }: { element: Extract<DeckElement, { kind: "countdown" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; placeholders: boolean; shown: QuizShown | null }) {
  const paused = shown?.phase === "asking" ? (shown.run?.paused ?? null) : null;
  const closesAt = shown?.phase === "asking" && !paused ? (shown.run?.closesAt ?? null) : null;
  // Redrawn a few times a second while it runs; the time read as it's drawn.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!closesAt) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 250);
    return () => clearInterval(timer);
  }, [closesAt]);
  const now = Date.now();
  const given = shown?.phase === "asking" ? shown.question.seconds : undefined;
  const seconds = paused ? (paused.left === null ? given : Math.ceil(paused.left / 1000)) : closesAt ? Math.max(0, Math.ceil((closesAt - (now + (shown?.run?.offset ?? 0))) / 1000)) : given;
  if (seconds === undefined && !(placeholders && !shown)) return null;
  return (
    <div style={{ ...place, ...text(element.font), display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", fontSize: element.size, fontWeight: 700, color: color(element.color), background: color(element.fill), fontVariantNumeric: "tabular-nums", opacity: seconds === undefined ? 0.45 : paused ? 0.6 : undefined }} data-element="countdown" data-seconds={seconds} data-paused={paused ? "" : undefined}>
      {seconds ?? 20}
    </div>
  );
}

function Choices({ element, place, text, color, placeholders, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; placeholders: boolean; shown: QuizShown | null }) {
  const { t } = useTranslation();
  if (shown?.phase === "join") return null;
  if (shown?.phase === "leaderboard") return <Leaderboard element={element} place={place} text={text} color={color} shown={shown} />;
  if (shown?.phase === "podium") return <Podium element={element} place={place} text={text} color={color} shown={shown} />;
  const question = shown?.question;
  if (question?.kind === "slide") {
    if (!question.text) return null;
    return (
      <div style={{ ...place, ...text(element.font), fontSize: element.size, color: color(element.color), lineHeight: 1.35, whiteSpace: "pre-wrap", overflowWrap: "break-word", overflow: "hidden" }} data-element="choices" data-kind="slide">
        {question.text}
      </div>
    );
  }
  if (question?.kind === "order") return <Puzzle element={element} place={place} text={text} color={color} shown={shown!} />;
  if (question?.kind === "slider") return <Scale element={element} place={place} text={text} color={color} shown={shown!} />;
  if (question?.kind === "pin") return null;
  if (question?.kind === "cloud") return <Cloud element={element} place={place} text={text} color={color} shown={shown!} />;
  if (question?.kind === "rating") return <Rating element={element} place={place} text={text} color={color} shown={shown!} />;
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

/**
 * A Puzzle's tiles (issue #702): shuffled while it's asked, as the phones
 * show them; with the results, in their right order, numbered, with how many
 * put them so.
 */
function Puzzle({ element, place, text, color, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; shown: QuizShown }) {
  const { t } = useTranslation();
  const results = shown.phase === "results";
  // Lettered as they're shuffled, the same on the phones: a letter doesn't give the order away.
  const shuffled = quizShuffled(shown.question.choices, shown.question.id).map((choice, index) => ({ ...choice, letter: QUIZ_CHOICE_LETTERS[index], tile: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length] }));
  const tiles = results ? shown.question.choices.map((choice) => shuffled.find((one) => one.id === choice.id)!) : shuffled;
  return (
    <div style={{ ...place, ...text(element.font), display: "flex", flexDirection: "column", gap: element.gap, fontSize: element.size, color: color(element.color) }} data-element="choices" data-kind="order" data-phase={shown.phase}>
      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))`, gap: element.gap }}>
        {tiles.map((tile, index) => (
          <div key={tile.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: element.size * 0.3, padding: element.size * 0.4, background: tile.tile, borderRadius: element.radius, minHeight: 0, overflow: "hidden", textAlign: "center", lineHeight: 1.15 }} data-tile={tile.letter}>
            {results ? <span style={{ fontWeight: 800, fontSize: "1.3em" }}>{index + 1}</span> : <Letter letter={tile.letter} color={tile.tile} />}
            <span style={{ overflowWrap: "break-word", minWidth: 0 }}>{tile.text}</span>
          </div>
        ))}
      </div>
      {results ? (
        <div style={{ textAlign: "center", fontWeight: 700, fontSize: "0.8em" }} data-right={shown.right}>
          {t("screens.quizSlide.right", { count: shown.right })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A Slider's scale (issue #702): its ends and unit while it's asked; with
 * the results, a dot for each number answered, stacked where they meet, and
 * the right answer marked with its margin.
 */
function Scale({ element, place, text, color, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; shown: QuizShown }) {
  const { t } = useTranslation();
  const slider = shown.question.slider!;
  const results = shown.phase === "results";
  const at = (value: number) => `${((value - slider.min) / (slider.max - slider.min)) * 100}%`;
  const width = Number(place.width) || 1000;
  const height = Number(place.height) || 400;
  const dot = Math.max(8, Math.min(element.size * 0.5, height / 12));
  // Numbers that meet stack up: a column a dot wide.
  const columns = new Map<number, number>();
  const dots = results
    ? shown.values.map((value) => {
        const column = Math.round((((value - slider.min) / (slider.max - slider.min)) * width) / dot);
        const row = columns.get(column) ?? 0;
        columns.set(column, row + 1);
        return { value, left: column * dot, row };
      })
    : [];
  const unit = slider.unit ? ` ${slider.unit}` : "";
  const label = (value: number) => `${value.toLocaleString()}${unit}`;
  const lineTop = height * 0.7;
  return (
    <div style={{ ...place, ...text(element.font), fontSize: element.size, color: color(element.color) }} data-element="choices" data-kind="slider" data-phase={shown.phase}>
      {results ? (
        <div style={{ position: "absolute", left: `calc(${at(Math.max(slider.min, slider.answer - slider.margin))})`, width: `calc(${at(Math.min(slider.max, slider.answer + slider.margin))} - ${at(Math.max(slider.min, slider.answer - slider.margin))})`, minWidth: 4, top: 0, height: lineTop, background: "rgba(47,158,91,0.35)", borderRadius: 6 }} data-answer={slider.answer} />
      ) : null}
      {dots.map((one, index) => (
        <span key={index} style={{ position: "absolute", left: one.left - dot / 2, top: lineTop - dot * (one.row + 1.2), width: dot * 0.9, height: dot * 0.9, borderRadius: "50%", background: QUIZ_CHOICE_COLORS[1], border: "2px solid #ffffff" }} data-value={one.value} />
      ))}
      <div style={{ position: "absolute", left: 0, right: 0, top: lineTop, height: Math.max(6, element.size * 0.15), background: "rgba(255,255,255,0.85)", borderRadius: 99 }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: lineTop + element.size * 0.5, display: "flex", justifyContent: "space-between", fontSize: "0.7em" }}>
        <span>{label(slider.min)}</span>
        <span>{label(slider.max)}</span>
      </div>
      {results ? (
        <div style={{ position: "absolute", left: at(slider.answer), top: lineTop + element.size * 0.4, transform: "translateX(-50%)", fontWeight: 800, whiteSpace: "nowrap" }}>
          ✓ {label(slider.answer)}
          <div style={{ fontWeight: 600, fontSize: "0.6em", textAlign: "center" }} data-right={shown.right}>
            {t("screens.quizSlide.right", { count: shown.right })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A Word cloud (issue #713): the words sent, the most sent the biggest,
 * filling as they come while it's asked; a word kept off the screens never
 * reaches here.
 */
function Cloud({ element, place, text, color, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; shown: QuizShown }) {
  const { t } = useTranslation();
  const words = shown.cloud.slice(0, 40);
  const most = Math.max(1, ...words.map((one) => one.count));
  const placed = words.map((one, index) => ({ ...one, index }));
  return (
    <div style={{ ...place, ...text(element.font), display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "center", justifyContent: "center", gap: `${element.gap * 0.4}px ${element.gap}px`, fontSize: element.size, color: color(element.color), overflow: "hidden", lineHeight: 1.1, opacity: shown.sample ? 0.85 : undefined }} data-element="choices" data-kind="cloud" data-phase={shown.phase}>
      {placed.length ? (
        placed.map((one) => (
          <span key={one.word} style={{ fontSize: `${0.6 + 1.6 * (one.count / most)}em`, fontWeight: one.count === most ? 800 : 600, color: QUIZ_CLOUD_COLORS[one.index % QUIZ_CLOUD_COLORS.length], whiteSpace: "nowrap" }} data-word={one.word} data-count={one.count}>
            {one.word}
          </span>
        ))
      ) : (
        <span style={{ opacity: 0.6, fontSize: "0.7em" }}>{t(shown.question.reveal === "results" && shown.phase === "asking" ? "screens.quizSlide.cloudLater" : "screens.quizSlide.cloudEmpty")}</span>
      )}
    </div>
  );
}

/** A cloud's colours: light enough to read on a dark slide. */
const QUIZ_CLOUD_COLORS = ["#ffffff", "#ffd166", "#7bdff2", "#b8f2a6", "#ffadad", "#cdb4ff"];

/**
 * A Rating (issue #713): its numbers, with the words at its ends, while it's
 * asked; with the results, the average and a bar for each number.
 */
function Rating({ element, place, text, color, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; shown: QuizShown }) {
  const { t, i18n } = useTranslation();
  const rating = shown.question.rating ?? { max: 5 };
  const numbers = Array.from({ length: rating.max }, (_, index) => index + 1);
  const results = shown.phase === "results";
  const counts = numbers.map((value) => shown.values.filter((one) => one === value).length);
  const most = Math.max(1, ...counts);
  const average = shown.values.length ? shown.values.reduce((sum, one) => sum + one, 0) / shown.values.length : null;
  const ends = rating.low || rating.high ? (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.6em", opacity: 0.85 }}>
      <span>{rating.low}</span>
      <span>{rating.high}</span>
    </div>
  ) : null;
  return (
    <div style={{ ...place, ...text(element.font), display: "flex", flexDirection: "column", gap: element.gap * 0.5, fontSize: element.size, color: color(element.color) }} data-element="choices" data-kind="rating" data-phase={shown.phase}>
      {results ? (
        <div style={{ textAlign: "center", fontWeight: 800 }} data-average={average === null ? "" : average.toFixed(1)}>
          {average === null ? "–" : t("screens.quizSlide.average", { value: average.toLocaleString(i18n.language, { maximumFractionDigits: 1 }) })}
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `repeat(${rating.max}, minmax(0, 1fr))`, gap: element.gap * (rating.max > 5 ? 0.4 : 1), alignItems: results ? "end" : "center" }}>
        {numbers.map((value, index) => (
          <div key={value} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "stretch", height: "100%", minHeight: 0 }} data-value={value} data-count={results ? counts[index] : undefined}>
            {results ? (
              <>
                <div style={{ textAlign: "center", fontSize: "0.6em", fontWeight: 700 }}>{counts[index]}</div>
                <div style={{ height: `${(counts[index]! / most) * 70}%`, minHeight: 4, background: QUIZ_CHOICE_COLORS[1], borderRadius: element.radius * 0.5 }} />
                <div style={{ textAlign: "center", fontWeight: 800, paddingTop: element.size * 0.2 }}>{value}</div>
              </>
            ) : (
              <div style={{ aspectRatio: "1", maxHeight: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(255,255,255,0.12)", border: "3px solid rgba(255,255,255,0.7)", borderRadius: element.radius, fontWeight: 800 }}>{value}</div>
            )}
          </div>
        ))}
      </div>
      {ends}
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
function Join({ element, place, color, label, closed, run, joined }: { element: Extract<DeckElement, { kind: "join" }>; place: CSSProperties; color: (value: string | undefined) => string | undefined; label: string; closed: string; run: QuizShown["run"]; joined: string }) {
  const address = run?.joinUrl ?? "https://oneverse.top";
  const svg = useMemo(() => renderSVG(address, { pixelSize: 8, whiteColor: "#ffffff", blackColor: "#000000" }), [address]);
  const size = Math.min(Number(place.width) || 0, Number(place.height) || 0);
  // Joining closed (issue #783): no way in to show, only that and who's in.
  if (run?.joiningClosed) {
    return (
      <div style={{ ...place, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: size * 0.04, padding: size * 0.06, background: color(element.fill), borderRadius: size * 0.06, color: color(element.color) }} data-element="join" data-closed="" data-code={run.code}>
        <div style={{ font: `600 ${Math.max(10, size * 0.09)}px/1.15 system-ui, sans-serif`, textAlign: "center" }}>{closed}</div>
        <div style={{ font: `500 ${Math.max(9, size * 0.06)}px/1 system-ui, sans-serif`, opacity: 0.8 }} data-joined={run.participants}>{joined}</div>
      </div>
    );
  }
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
  const media = shown?.phase === "join" || shown?.phase === "leaderboard" || shown?.phase === "podium" ? null : (shown?.media ?? null);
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
  if (media.kind === "picture" && shown?.question.kind === "pin") return <PinPicture media={media} box={box} shown={shown} />;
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

/**
 * A Pin answer's picture (issue #702), drawn whole so a spot on it is the
 * same spot on every phone; with the results, the right places outlined and a
 * dot where each phone put its pin.
 */
function PinPicture({ media, box, shown }: { media: QuizFileView; box: CSSProperties; shown: QuizShown }) {
  const W = Number(box.width) || 0;
  const H = Number(box.height) || 0;
  const ratio = media.width && media.height ? media.width / media.height : W / Math.max(1, H);
  const w = Math.min(W, H * ratio);
  const h = w / ratio;
  const results = shown.phase === "results";
  const dot = Math.max(10, Math.min(w, h) / 30);
  return (
    <div style={{ ...box, overflow: "visible", borderRadius: 0 }} data-element="media" data-kind="picture" data-pin="">
      <div style={{ position: "absolute", left: (W - w) / 2, top: (H - h) / 2, width: w, height: h, borderRadius: box.borderRadius, overflow: "hidden" }}>
        <img src={media.url} alt="" draggable={false} style={{ width: "100%", height: "100%", maxWidth: "none", display: "block" }} />
        {results
          ? (shown.question.zones ?? []).map((zone, index) => (
              <div key={`z${index}`} style={{ position: "absolute", left: `${zone.x * 100}%`, top: `${zone.y * 100}%`, width: `${zone.w * 100}%`, height: `${zone.h * 100}%`, border: "4px solid #2f9e5b", background: "rgba(47,158,91,0.25)", borderRadius: 8 }} data-zone={index} />
            ))
          : null}
        {results
          ? shown.pins.map((pin, index) => (
              <span key={index} style={{ position: "absolute", left: `calc(${pin.x * 100}% - ${dot / 2}px)`, top: `calc(${pin.y * 100}% - ${dot / 2}px)`, width: dot, height: dot, borderRadius: "50%", background: QUIZ_CHOICE_COLORS[0], border: "2px solid #ffffff", boxShadow: "0 1px 3px rgba(0,0,0,0.5)" }} data-pin-dot="" />
            ))
          : null}
      </div>
    </div>
  );
}

/** How many names the leaderboard shows (issue #711). */
const LEADERBOARD = 5;

/** The best scores so far (issue #711), after a question's results: a bar each, best first, the score at its end. */
function Leaderboard({ element, place, text, color, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; shown: QuizShown }) {
  const { t } = useTranslation();
  const best = shown.standings.slice(0, LEADERBOARD);
  const top = Math.max(1, best[0]?.score ?? 1);
  return (
    <div style={{ ...place, ...text(element.font), display: "grid", gridTemplateRows: `repeat(${LEADERBOARD}, minmax(0, 1fr))`, gap: element.gap, fontSize: element.size, color: color(element.color) }} data-element="choices" data-phase="leaderboard" data-count={best.length}>
      {best.length === 0 ? <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gridRow: "1 / -1", opacity: 0.6 }}>{t("screens.quizSlide.nobody")}</div> : null}
      {best.map((one, index) => (
        <div key={index} style={{ display: "flex", alignItems: "center", gap: element.size * 0.5, minHeight: 0 }} data-standing={index + 1}>
          <span style={{ width: "1.6em", textAlign: "right", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{index + 1}</span>
          <div style={{ position: "relative", flex: 1, height: "100%", minWidth: 0 }}>
            <div style={{ position: "absolute", inset: 0, right: `${(1 - Math.max(0.25, one.score / top)) * 100}%`, background: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length], borderRadius: element.radius }} />
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: element.size * 0.5, padding: `0 ${element.size * 0.6}px`, lineHeight: 1.1 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }} data-name="">{one.name}</span>
              <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }} data-score={one.score}>{one.score.toLocaleString()}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The final podium (issue #711): the top three on steps, the winner in the middle and highest, then the next few. */
function Podium({ element, place, text, color, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; shown: QuizShown }) {
  const { t } = useTranslation();
  const [first, second, third] = shown.standings;
  const rest = shown.standings.slice(3, 6);
  const steps = [
    { one: second, place: 2, height: 0.62, tile: QUIZ_CHOICE_COLORS[1] },
    { one: first, place: 1, height: 0.85, tile: QUIZ_CHOICE_COLORS[2] },
    { one: third, place: 3, height: 0.45, tile: QUIZ_CHOICE_COLORS[3] },
  ];
  return (
    <div style={{ ...place, ...text(element.font), display: "flex", gap: element.gap * 2, fontSize: element.size, color: color(element.color) }} data-element="choices" data-phase="podium">
      {!first ? <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", opacity: 0.6 }}>{t("screens.quizSlide.nobody")}</div> : null}
      {first ? (
        <div style={{ flex: rest.length ? 3 : 1, display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", alignItems: "end", gap: element.gap, minWidth: 0 }}>
          {steps.map(({ one, place: at, height, tile }) => (
            <div key={at} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%", minWidth: 0 }} data-podium={at}>
              {one ? (
                <div style={{ textAlign: "center", lineHeight: 1.15, paddingBottom: element.size * 0.3 }}>
                  <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} data-name="">{one.name}</div>
                  <div style={{ fontSize: "0.7em", opacity: 0.85, fontVariantNumeric: "tabular-nums" }} data-score={one.score}>{one.score.toLocaleString()}</div>
                </div>
              ) : null}
              <div style={{ height: `${height * 75}%`, background: one ? tile : "rgba(255,255,255,0.12)", borderRadius: `${element.radius}px ${element.radius}px 0 0`, display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: element.size * 0.3, fontSize: "1.6em", fontWeight: 800 }}>{at}</div>
            </div>
          ))}
        </div>
      ) : null}
      {rest.length ? (
        <ol style={{ flex: 1, margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: element.gap, fontSize: "0.6em", minWidth: 0 }}>
          {rest.map((one, index) => (
            <li key={index} style={{ display: "flex", justifyContent: "space-between", gap: element.size * 0.3, padding: `${element.size * 0.2}px ${element.size * 0.4}px`, background: "rgba(255,255,255,0.1)", borderRadius: element.radius }} data-standing={index + 4}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {index + 4}. {one.name}
              </span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{one.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
