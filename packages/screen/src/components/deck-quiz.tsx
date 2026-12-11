import { QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, quizSampleCounts, quizStep, type DeckElement, type DeckQuizzes, type DeckSlide, type QuizQuestion } from "@oneverse/core";
import { createContext, useContext, useMemo, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { renderSVG } from "uqr";

/** What a Quiz slide's step shows (issue #649): its question, asked or with its results; null for a slide without its quiz. */
export interface QuizShown {
  question: QuizQuestion;
  index: number;
  total: number;
  phase: "asking" | "results";
  /** Each choice's answers; without a run, samples (`quizSampleCounts`). */
  counts: number[];
  sample: boolean;
}

export const QuizHere = createContext<QuizShown | null>(null);

/** The question a Quiz slide shows at a step (the first, asked, in the editor), from the quizzes sent with its deck. */
export function useQuizShown(slide: DeckSlide, quizzes: DeckQuizzes | undefined, step: number | undefined): QuizShown | null {
  const quiz = slide.quiz ? quizzes?.[slide.quiz.quizId] : null;
  return useMemo(() => {
    if (!quiz) return null;
    const at = quizStep(quiz.document, step ?? 0);
    if (!at) return null;
    return { ...at, total: quiz.document.questions.length, counts: quizSampleCounts(at.question), sample: true };
  }, [quiz, step]);
}

type QuizElement = Extract<DeckElement, { kind: "question" | "choices" | "join" | "countdown" }>;

/**
 * A Quiz slide's parts (issue #649), drawn from the question its step shows:
 * the question's words, its choices (then how many chose each, the right
 * ones marked), how to join, and its time. Without a quiz (the editor before
 * one is chosen) they say what goes there, faded; on a screen, nothing.
 */
export function DeckQuizElement({ element, place, text, color, placeholders }: { element: QuizElement; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; placeholders: boolean }) {
  const shown = useContext(QuizHere);
  const { t } = useTranslation();
  if (element.kind === "question") {
    const words = shown?.question.prompt || (placeholders ? t(shown ? "screens.quizSlide.question" : "screens.quizSlide.noQuiz") : "");
    if (!words) return null;
    return (
      <div
        style={{ ...place, ...text(element.font), display: "flex", flexDirection: "column", justifyContent: element.valign === "middle" ? "center" : element.valign === "bottom" ? "flex-end" : "flex-start", textAlign: element.align, fontSize: element.size, fontWeight: element.bold ? 700 : undefined, lineHeight: 1.2, color: color(element.color), overflowWrap: "break-word", opacity: shown?.question.prompt ? undefined : 0.45 }}
        data-element="question"
      >
        <p style={{ margin: 0 }}>{words}</p>
      </div>
    );
  }
  if (element.kind === "choices") return <Choices element={element} place={place} text={text} color={color} placeholders={placeholders} shown={shown} />;
  if (element.kind === "countdown") {
    const seconds = shown?.phase === "asking" ? shown.question.seconds : undefined;
    if (!seconds && !(placeholders && !shown)) return null;
    return (
      <div style={{ ...place, ...text(element.font), display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", fontSize: element.size, fontWeight: 700, color: color(element.color), background: color(element.fill), fontVariantNumeric: "tabular-nums", opacity: seconds ? undefined : 0.45 }} data-element="countdown">
        {seconds ?? 20}
      </div>
    );
  }
  return placeholders ? <Join element={element} place={place} color={color} label={t("screens.quizSlide.join")} /> : null;
}

function Choices({ element, place, text, color, placeholders, shown }: { element: Extract<DeckElement, { kind: "choices" }>; place: CSSProperties; text: (font: string | undefined) => CSSProperties; color: (value: string | undefined) => string | undefined; placeholders: boolean; shown: QuizShown | null }) {
  const { t } = useTranslation();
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

/** How to join (issue #649): the address's QR code and the run's code; until runs come (Q2), a faded sample in the editor. */
function Join({ element, place, color, label }: { element: Extract<DeckElement, { kind: "join" }>; place: CSSProperties; color: (value: string | undefined) => string | undefined; label: string }) {
  const svg = useMemo(() => renderSVG("https://oneverse.top", { pixelSize: 8, whiteColor: "#ffffff", blackColor: "#000000" }), []);
  const size = Math.min(Number(place.width) || 0, Number(place.height) || 0);
  return (
    <div style={{ ...place, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: size * 0.05, background: color(element.fill), borderRadius: size * 0.06, color: color(element.color), opacity: 0.45 }} data-element="join" data-empty="">
      <div style={{ width: size * 0.62, height: size * 0.62, padding: size * 0.03, background: "#ffffff", borderRadius: size * 0.04 }} dangerouslySetInnerHTML={{ __html: svg.replace("<svg", '<svg width="100%" height="100%"') }} />
      <div style={{ font: `600 ${Math.max(10, size * 0.08)}px/1.1 system-ui, sans-serif`, textAlign: "center" }}>{label}</div>
      <div style={{ font: `800 ${Math.max(12, size * 0.12)}px/1 ui-monospace, monospace`, letterSpacing: "0.15em" }}>••••••</div>
    </div>
  );
}
