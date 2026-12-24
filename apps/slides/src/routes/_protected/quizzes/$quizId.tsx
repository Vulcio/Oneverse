import { ApiError, changeQuizQuestionKind, deckQuizSlide, deckTemplateLook, generateId, ID_PREFIXES, mergeQuizDocuments, newQuizQuestion, QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, QUIZ_LIMITS, QUIZ_QUESTION_KINDS, QUIZ_TIMES, quizAsks, quizIsScored, quizQuestionIsScored, quizStep, quizStepOf, quizSteps, type MediaItem, type QuizZone, type QuizDetail, type QuizDocument, type QuizFileView, type QuizMediaKind, type QuizQuestion, type QuizQuestionKind } from "@oneverse/core";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowDown, ArrowLeft, ArrowUp, BarChart3, Check, Film, GalleryHorizontal, ImagePlus, Library, Music, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { Textarea } from "@oneverse/ui/components/textarea";
import { toast } from "@oneverse/ui/components/toast";
import { cn } from "@oneverse/ui/lib/utils";
import { MediaDialog } from "#/components/media-dialog";
import { browseRailItems, Rail } from "#/components/rail";
import { NotSaved, SaveDialogs } from "#/components/save-dialogs";
import { apiClient } from "#/lib/api-client";
import { useDocumentSaver, type DocumentSaving } from "#/lib/use-document-saver";
import type { TextKey } from "@oneverse/ui/lib/texts";

/** A quiz's questions (issue #649), edited and saved as they change, beside a preview of its Quiz slide. */
export const Route = createFileRoute("/_protected/quizzes/$quizId")({
  component: QuizEditor,
});

/** How a quiz's document is saved. */
const QUIZ_SAVING: DocumentSaving<QuizDocument, QuizDetail> = {
  send: (id, document) => apiClient.updateQuiz(id, { document }),
  read: (id) => apiClient.getQuiz(id),
  merge: mergeQuizDocuments,
  changedCode: "QUIZ_CHANGED",
};
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const PREVIEW_SIZE = { width: 1920, height: 1080 };

function QuizEditor() {
  const { t } = useTranslation();
  const { session } = Route.useRouteContext();
  const { quizId } = Route.useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<QuizDetail | null>(null);
  const [doc, setDoc] = useState<QuizDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);
  const [phase, setPhase] = useState<PreviewPhase>("asking");
  const [deleting, setDeleting] = useState(false);
  const latest = useRef<QuizDocument | null>(null);
  const words = useMemo(() => ({ true: t("slidesApp.quizzes.trueWord"), false: t("slidesApp.quizzes.falseWord") }), [t]);

  const show = useCallback((document: QuizDocument, next: QuizDetail) => {
    setQuiz({ ...next, document });
    setDoc(document);
    latest.current = document;
  }, []);
  const saves = useDocumentSaver(quizId, QUIZ_SAVING, show);
  const { saver } = saves;
  const opened = useCallback(
    (next: QuizDetail) => {
      saver.current?.open(next.document);
      show(next.document, next);
    },
    [saver, show],
  );
  useEffect(() => {
    apiClient
      .getQuiz(quizId)
      .then(opened)
      .catch((err: unknown) => setError(err instanceof ApiError && err.status === 404 ? t("slidesApp.notFound") : message(err)));
  }, [quizId, opened, t]);

  /** A change: shown at once, saved a moment after the last one. */
  const change = useCallback(
    (edit: (document: QuizDocument) => QuizDocument) => {
      if (!latest.current) return;
      const next = edit(latest.current);
      latest.current = next;
      setDoc(next);
      saver.current?.change(next);
    },
    [saver],
  );

  const changeQuestion = (id: string, edit: (question: QuizQuestion) => QuizQuestion) => change((document) => ({ ...document, questions: document.questions.map((question) => (question.id === id ? edit(question) : question)) }));
  const add = (kind: QuizQuestionKind) => {
    change((document) => ({ ...document, questions: [...document.questions, newQuizQuestion(kind, words)] }));
    setFocused(doc?.questions.length ?? 0);
    setPhase("asking");
  };
  const move = (index: number, by: -1 | 1) =>
    change((document) => {
      const questions = [...document.questions];
      const [one] = questions.splice(index, 1);
      questions.splice(index + by, 0, one!);
      return { ...document, questions };
    });
  const remove = (id: string) => change((document) => ({ ...document, questions: document.questions.filter((question) => question.id !== id) }));
  const rename = async (name: string) => {
    if (!quiz || !name.trim() || name.trim() === quiz.name) return;
    try {
      const saved = await apiClient.updateQuiz(quizId, { name: name.trim() });
      setQuiz((current) => (current ? { ...current, name: saved.name } : saved));
    } catch (err) {
      toast.error(message(err));
    }
  };
  const deleteQuiz = async () => {
    setDeleting(true);
    try {
      await apiClient.deleteQuiz(quizId);
      saver.current?.stop();
      await navigate({ to: "/quizzes" });
    } catch (err) {
      toast.error(message(err));
      setDeleting(false);
    }
  };

  // Its Quiz slide as the deck's default look draws it, at the question chosen.
  const slide = useMemo(() => deckQuizSlide(quizId, { size: PREVIEW_SIZE, look: deckTemplateLook(null) }), [quizId]);
  const look = useMemo(() => ({ files: [], quizzes: doc ? { [quizId]: { name: quiz?.name ?? "", document: doc, files: quiz?.files ?? [] } } : {}, placeholders: true }), [doc, quiz?.name, quiz?.files, quizId]);
  const shownIndex = doc ? Math.min(focused, Math.max(0, doc.questions.length - 1)) : 0;
  // The steps the question has on the slide (issue #711): asked, its results, the leaderboard after it, the podium after the last.
  const phases = useMemo(() => (doc ? PREVIEW_PHASES.filter((one) => Array.from({ length: quizSteps(doc) }, (_, at) => quizStep(doc, at)).some((at) => at?.index === shownIndex && at.phase === one)) : []), [doc, shownIndex]);
  const step = doc ? quizStepOf(doc, shownIndex, phases.includes(phase) ? phase : "asking") : 1;

  if (error || !quiz || !doc) {
    return (
      <div className="flex h-dvh">
        <Rail session={session} items={browseRailItems(t, "quizzes", session)} />
        <main className="flex flex-1 flex-col items-center px-4 py-10">{error ? <FieldError>{error}</FieldError> : <Spinner label={t("common.loading")} />}</main>
      </div>
    );
  }
  const editable = quiz.canEdit;
  return (
    <div className="flex h-dvh">
      <Rail session={session} items={browseRailItems(t, "quizzes", session)} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
          <Button variant="ghost" size="icon" render={<Link to="/quizzes" aria-label={t("slidesApp.quizzes.back")} data-testid="quiz-back" />}>
            <ArrowLeft />
          </Button>
          <Input key={quiz.name} defaultValue={quiz.name} onBlur={(event) => void rename(event.target.value)} onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()} disabled={!editable} maxLength={QUIZ_LIMITS.name} className="h-9 max-w-sm font-medium" aria-label={t("slidesApp.name")} data-testid="quiz-name" />
          <span className="text-xs text-muted-foreground" data-testid="quiz-save-state" data-state={saves.state}>
            {saves.state === "saved" ? t("slidesApp.quizzes.saved") : saves.state === "saving" ? t("slidesApp.quizzes.saving") : <NotSaved />}
          </span>
          <span className="flex-1" />
          <Button variant="outline" size="sm" render={<Link to="/quizzes/$quizId/results" params={{ quizId }} data-testid="quiz-results-open" />}>
            <BarChart3 />
            {t("slidesApp.quizResults.open")}
          </Button>
          {editable ? <ConfirmButton label={<Trash2 />} confirmLabel={t("slidesApp.quizzes.delete")} busyLabel={t("slidesApp.quizzes.delete")} cancelLabel={t("common.cancel")} busy={deleting} onConfirm={() => void deleteQuiz()} /> : null}
        </header>
        <div className="flex min-h-0 flex-1 max-lg:flex-col-reverse">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 md:p-6">
            <label className="flex max-w-sm flex-col gap-1 text-sm">
              <span className="font-medium">{t("slidesApp.quizzes.results")}</span>
              <NativeSelect value={doc.settings.results} disabled={!editable} onChange={(event) => change((document) => ({ ...document, settings: { ...document.settings, results: event.target.value as QuizDocument["settings"]["results"] } }))} data-testid="quiz-results">
                <option value="after">{t("slidesApp.quizzes.resultsAfter")}</option>
                <option value="end">{t("slidesApp.quizzes.resultsEnd")}</option>
                <option value="never">{t("slidesApp.quizzes.resultsNever")}</option>
              </NativeSelect>
            </label>
            {/* The best scores (issue #711): a quiz with right answers only. */}
            {quizIsScored(doc) ? (
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {doc.settings.results === "after" ? (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-primary" checked={doc.settings.leaderboard} disabled={!editable} onChange={(event) => change((document) => ({ ...document, settings: { ...document.settings, leaderboard: event.target.checked } }))} data-testid="quiz-leaderboard" />
                    {t("slidesApp.quizzes.leaderboard")}
                  </label>
                ) : null}
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-primary" checked={doc.settings.podium} disabled={!editable} onChange={(event) => change((document) => ({ ...document, settings: { ...document.settings, podium: event.target.checked } }))} data-testid="quiz-podium" />
                  {t("slidesApp.quizzes.podium")}
                </label>
              </div>
            ) : null}
            <ol className="flex flex-col gap-3" data-testid="quiz-questions">
              {doc.questions.map((question, index) => (
                <li key={question.id}>
                  <QuestionCard
                    question={question}
                    index={index}
                    number={doc.questions.slice(0, index + 1).filter(quizAsks).length}
                    count={doc.questions.length}
                    editable={editable}
                    focused={index === shownIndex}
                    words={words}
                    quizId={quizId}
                    files={quiz.files}
                    onFile={(file) => setQuiz((current) => (current ? { ...current, files: [...current.files.filter((one) => one.id !== file.id), file] } : current))}
                    onFocus={() => setFocused(index)}
                    onChange={(edit) => changeQuestion(question.id, edit)}
                    onMove={(by) => {
                      move(index, by);
                      setFocused(index + by);
                    }}
                    onRemove={() => remove(question.id)}
                  />
                </li>
              ))}
            </ol>
            {editable ? (
              <div className="flex flex-wrap gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="outline" data-testid="quiz-add" />}>
                    <Plus />
                    {t("slidesApp.quizzes.add")}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {QUESTION_KINDS.map((kind) => (
                      <DropdownMenuItem key={kind} onClick={() => add(kind)} data-testid={`quiz-add-${kind}`}>
                        {t(`slidesApp.quizzes.kinds.${kind}`)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {/* A slide between the questions, to tell the quiz's story (issue #704). */}
                <Button variant="outline" onClick={() => add("slide")} data-testid="quiz-add-slide">
                  <GalleryHorizontal />
                  {t("slidesApp.quizzes.addSlide")}
                </Button>
              </div>
            ) : null}
          </div>
          {/* Its Quiz slide, at the question being edited: asked, or with its results (samples until people answer). */}
          <aside className="flex shrink-0 flex-col gap-2 border-l bg-muted/30 p-4 lg:w-[26rem] max-lg:border-b max-lg:border-l-0" data-testid="quiz-preview">
            <div className="flex items-center gap-2">
              <h2 className="flex-1 text-sm font-medium">{t("slidesApp.quizzes.preview")}</h2>
              {phases.length > 1 && doc.questions[shownIndex] && quizAsks(doc.questions[shownIndex]) ? (
                <div className="flex rounded-md border p-0.5 text-xs" role="group">
                  {phases.map((one) => (
                    <button key={one} type="button" className={cn("rounded px-2 py-1", phase === one && "bg-background font-medium shadow-sm")} aria-pressed={phase === one} onClick={() => setPhase(one)} data-testid={`quiz-preview-${one}`}>
                      {t(PREVIEW_LABELS[one])}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="relative aspect-video w-full overflow-hidden rounded-lg border bg-black">{doc.questions.length ? <DeckSlideView deck={{ size: PREVIEW_SIZE }} slide={slide} look={look} step={step} /> : null}</div>
            {doc.questions.length && quizStep(doc, step)?.phase !== "asking" && quizStep(doc, step)?.phase !== "join" ? <p className="text-xs text-muted-foreground">{t("screens.quizSlide.sample")}</p> : null}
          </aside>
        </div>
      </main>
      <SaveDialogs
        of="quiz"
        clash={saves.clash ? { whole: saves.clash.whole, names: saves.clash.clashes.map((id) => questionTitle(saves.clash!.document, id)) } : null}
        onResolve={saves.resolve}
        leaving={saves.leaving}
        onStay={saves.stay}
        onLeave={saves.leave}
      />
    </div>
  );
}

/** A question by its place and what it asks. */
function questionTitle(document: QuizDocument, id: string): string {
  const index = document.questions.findIndex((one) => one.id === id);
  const prompt = document.questions[index]?.prompt;
  return prompt ? `${index + 1} (${prompt})` : String(index + 1);
}

/** The steps of a question the preview shows (issue #711), and their names. */
const PREVIEW_PHASES = ["asking", "results", "leaderboard", "podium"] as const;
type PreviewPhase = (typeof PREVIEW_PHASES)[number];
const PREVIEW_LABELS = { asking: "slidesApp.quizzes.asking", results: "slidesApp.quizzes.resultsStep", leaderboard: "slidesApp.quizzes.leaderboardStep", podium: "slidesApp.quizzes.podiumStep" } as const;

/** The kinds a question can be (a slide is added on its own). */
const QUESTION_KINDS = QUIZ_QUESTION_KINDS.filter((kind) => kind !== "slide");

function QuestionCard({
  question,
  index,
  number,
  count,
  editable,
  focused,
  words,
  quizId,
  files,
  onFile,
  onFocus,
  onChange,
  onMove,
  onRemove,
}: {
  question: QuizQuestion;
  index: number;
  /** Its number among the questions (slides not counted). */
  number: number;
  count: number;
  editable: boolean;
  focused: boolean;
  words: { true: string; false: string };
  quizId: string;
  files: QuizFileView[];
  onFile: (file: QuizFileView) => void;
  onFocus: () => void;
  onChange: (edit: (question: QuizQuestion) => QuizQuestion) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const takesOne = question.kind === "single" || question.kind === "truefalse";
  const setRight = (id: string, right: boolean) =>
    onChange((current) => ({
      ...current,
      choices: current.choices.map((choice) => {
        if (choice.id === id) return right ? { ...choice, correct: true as const } : { id: choice.id, text: choice.text };
        // One right answer for a question that takes one.
        return takesOne && right ? { id: choice.id, text: choice.text } : choice;
      }),
    }));
  const scored = quizQuestionIsScored(question);
  const isSlide = question.kind === "slide";
  const chooses = question.kind === "single" || question.kind === "multiple" || question.kind === "truefalse";
  return (
    <section className={cn("flex flex-col gap-3 rounded-xl border bg-background p-4", focused && "border-primary ring-1 ring-primary")} onFocusCapture={onFocus} onPointerDown={onFocus} data-testid="quiz-question" data-kind={question.kind}>
      <div className="flex flex-wrap items-center gap-2">
        {isSlide ? (
          <span className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold" data-testid="question-slide-badge">
            <GalleryHorizontal className="size-3.5" />
            {t("slidesApp.quizzes.slideBadge")}
          </span>
        ) : (
          <span className="flex size-7 items-center justify-center rounded-full bg-muted text-sm font-semibold tabular-nums">{number}</span>
        )}
        {isSlide ? null : <NativeSelect value={question.kind} disabled={!editable} onChange={(event) => onChange((current) => changeQuizQuestionKind(current, event.target.value as QuizQuestionKind, words))} aria-label={t("slidesApp.quizzes.kindLabel")} className="h-8 w-auto" data-testid="question-kind">
          {QUESTION_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`slidesApp.quizzes.kinds.${kind}`)}
            </option>
          ))}
        </NativeSelect>}
        <span className="flex-1" />
        {editable ? (
          <>
            <Button variant="ghost" size="icon" className="size-8" disabled={index === 0} onClick={() => onMove(-1)} aria-label={t("slidesApp.quizzes.up")} title={t("slidesApp.quizzes.up")} data-testid="question-up">
              <ArrowUp />
            </Button>
            <Button variant="ghost" size="icon" className="size-8" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={t("slidesApp.quizzes.down")} title={t("slidesApp.quizzes.down")} data-testid="question-down">
              <ArrowDown />
            </Button>
            <Button variant="ghost" size="icon" className="size-8" onClick={onRemove} aria-label={t("slidesApp.quizzes.remove")} title={t("slidesApp.quizzes.remove")} data-testid="question-remove">
              <Trash2 />
            </Button>
          </>
        ) : null}
      </div>
      <Textarea value={question.prompt} disabled={!editable} onChange={(event) => onChange((current) => ({ ...current, prompt: event.target.value.slice(0, QUIZ_LIMITS.prompt) }))} placeholder={t(isSlide ? "slidesApp.quizzes.slideTitlePlaceholder" : "slidesApp.quizzes.promptPlaceholder")} aria-label={t(isSlide ? "slidesApp.quizzes.slideTitle" : "slidesApp.quizzes.prompt")} rows={isSlide ? 1 : 2} className="resize-none text-base" data-testid="question-prompt" />
      {isSlide ? (
        <>
          <Textarea value={question.text ?? ""} disabled={!editable} onChange={(event) => onChange((current) => (event.target.value ? { ...current, text: event.target.value.slice(0, QUIZ_LIMITS.text) } : (({ text: _gone, ...rest }) => rest)(current)))} placeholder={t("slidesApp.quizzes.slideText")} aria-label={t("slidesApp.quizzes.slideText")} rows={3} className="resize-none" data-testid="slide-text" />
          <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.slideHint")}</p>
        </>
      ) : null}
      <QuestionMedia question={question} editable={editable} quizId={quizId} files={files} onFile={onFile} onChange={onChange} kinds={question.kind === "pin" ? ["picture"] : undefined} />
      {question.kind === "pin" ? <PinZones question={question} editable={editable} files={files} onChange={onChange} /> : null}
      {question.kind === "slider" && question.slider ? <SliderFields slider={question.slider} editable={editable} onChange={(slider) => onChange((current) => ({ ...current, slider }))} /> : null}
      {question.kind === "rating" && question.rating ? <RatingFields rating={question.rating} editable={editable} onChange={(rating) => onChange((current) => ({ ...current, rating }))} /> : null}
      {question.kind === "cloud" ? (
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm">
            {t("slidesApp.quizzes.reveal")}
            <NativeSelect value={question.reveal ?? "live"} disabled={!editable} onChange={(event) => onChange((current) => (event.target.value === "live" ? (({ reveal: _gone, ...rest }) => rest)(current) : { ...current, reveal: event.target.value as "results" | "approved" }))} className="h-8 w-auto" data-testid="cloud-reveal">
              {(["live", "results", "approved"] as const).map((reveal) => (
                <option key={reveal} value={reveal}>
                  {t(`slidesApp.quizzes.reveals.${reveal}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <p className="text-xs text-muted-foreground" data-testid="cloud-hint">{t("slidesApp.quizzes.cloudHint")} {t(`slidesApp.quizzes.revealHints.${question.reveal ?? "live"}`)}</p>
        </div>
      ) : null}
      {question.kind === "order" ? <OrderTiles question={question} editable={editable} onChange={onChange} /> : null}
      {chooses ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {question.choices.map((choice, at) => (
            <li key={choice.id} className="flex items-center gap-2 rounded-lg p-1.5 pl-2" style={{ background: `${QUIZ_CHOICE_COLORS[at % QUIZ_CHOICE_COLORS.length]}22` }} data-testid="question-choice">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: QUIZ_CHOICE_COLORS[at % QUIZ_CHOICE_COLORS.length] }} aria-hidden>
                {QUIZ_CHOICE_LETTERS[at]}
              </span>
              <Input value={choice.text} disabled={!editable || question.kind === "truefalse"} onChange={(event) => onChange((current) => ({ ...current, choices: current.choices.map((one) => (one.id === choice.id ? { ...one, text: event.target.value.slice(0, QUIZ_LIMITS.choice) } : one)) }))} aria-label={t("slidesApp.quizzes.choice", { letter: QUIZ_CHOICE_LETTERS[at] ?? "" })} className="h-8 flex-1 bg-background" data-testid="choice-text" />
              <Button variant={choice.correct ? "default" : "outline"} size="icon" className="size-8 shrink-0" disabled={!editable} aria-pressed={!!choice.correct} onClick={() => setRight(choice.id, !choice.correct)} aria-label={t("slidesApp.quizzes.right")} title={t("slidesApp.quizzes.right")} data-testid="choice-right">
                <Check />
              </Button>
              {editable && question.kind !== "truefalse" && question.choices.length > 2 ? (
                <Button variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => onChange((current) => ({ ...current, choices: current.choices.filter((one) => one.id !== choice.id) }))} aria-label={t("slidesApp.quizzes.removeChoice")} title={t("slidesApp.quizzes.removeChoice")} data-testid="choice-remove">
                  <X />
                </Button>
              ) : null}
            </li>
          ))}
          {editable && question.kind !== "truefalse" && question.choices.length < QUIZ_LIMITS.choices ? (
            <li>
              <Button variant="ghost" size="sm" onClick={() => onChange((current) => ({ ...current, choices: [...current.choices, { id: generateId(ID_PREFIXES.quizChoice), text: "" }] }))} data-testid="choice-add">
                <Plus />
                {t("slidesApp.quizzes.addChoice")}
              </Button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {chooses && !scored ? <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.pollHint")}</p> : null}
      {isSlide ? null : <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          {t("slidesApp.quizzes.time")}
          <NativeSelect value={question.seconds ?? ""} disabled={!editable} onChange={(event) => onChange((current) => (event.target.value ? { ...current, seconds: Number(event.target.value) } : (({ seconds: _gone, ...rest }) => rest)(current)))} className="h-8 w-auto" data-testid="question-time">
            <option value="">{t("slidesApp.quizzes.noTime")}</option>
            {[...new Set([...QUIZ_TIMES, ...(question.seconds ? [question.seconds] : [])])]
              .sort((a, b) => a - b)
              .map((seconds) => (
                <option key={seconds} value={seconds}>
                  {t("slidesApp.quizzes.seconds", { count: seconds })}
                </option>
              ))}
          </NativeSelect>
        </label>
        {question.kind !== "text" && scored ? (
          <label className="flex items-center gap-2">
            {t("slidesApp.quizzes.points")}
            <NativeSelect value={question.points} disabled={!editable} onChange={(event) => onChange((current) => ({ ...current, points: event.target.value as QuizQuestion["points"] }))} className="h-8 w-auto" data-testid="question-points">
              {(["none", "standard", "double"] as const).map((points) => (
                <option key={points} value={points}>
                  {t(`slidesApp.quizzes.pointsKinds.${points}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : null}
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" checked={!!question.anonymous} disabled={!editable} onChange={(event) => onChange((current) => (event.target.checked ? { ...current, anonymous: true } : (({ anonymous: _gone, ...rest }) => rest)(current)))} data-testid="question-anonymous" />
          {t("slidesApp.quizzes.anonymous")}
        </label>
      </div>}
    </section>
  );
}

const MEDIA_ACCEPT: Record<QuizMediaKind, string> = {
  picture: "image/jpeg,image/png,image/webp,image/avif,image/gif",
  audio: "audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/wav,audio/webm,audio/flac,.mp3,.m4a,.aac,.ogg,.wav,.flac",
  video: "video/mp4,video/webm",
};

/** A question's picture, sound or video (issue #700): added, seen, replaced or taken off. Its file stays with the quiz. */
function QuestionMedia({ question, editable, quizId, files, onFile, onChange, kinds }: { question: QuizQuestion; editable: boolean; quizId: string; files: QuizFileView[]; onFile: (file: QuizFileView) => void; onChange: (edit: (question: QuizQuestion) => QuizQuestion) => void; /** The kinds it may be (a Pin answer: a picture). */ kinds?: QuizMediaKind[] }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<QuizMediaKind>("picture");
  const [busy, setBusy] = useState(false);
  const media = question.media;
  const file = media ? files.find((one) => one.id === media.file) : undefined;
  const pick = (next: QuizMediaKind) => {
    setKind(next);
    // The input's accept follows the kind before it opens.
    requestAnimationFrame(() => input.current?.click());
  };
  const upload = async (chosen: File) => {
    setBusy(true);
    try {
      const added = await apiClient.uploadQuizFile(quizId, kind, chosen, chosen.name);
      onFile(added);
      onChange((current) => ({ ...current, media: { file: added.id, kind, fit: current.media?.fit ?? "contain" } }));
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  };
  const [fromMedia, setFromMedia] = useState(false);
  const take = async (item: MediaItem) => {
    setBusy(true);
    try {
      const added = await apiClient.addQuizFileFromMedia(quizId, item.id);
      onFile(added);
      onChange((current) => ({ ...current, media: { file: added.id, kind: added.kind, fit: current.media?.fit ?? "contain" } }));
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  };
  // A YouTube video can't be asked about: a question shows files.
  const library = (
    <>
      <Button variant={media && file ? "ghost" : "outline"} size="sm" disabled={busy} onClick={() => setFromMedia(true)} data-testid="question-media-from">
        <Library />
        {t("media.picker.button")}
      </Button>
      {fromMedia ? <MediaDialog kind={kinds ? "picture" : undefined} files onPick={(item) => void take(item)} onClose={() => setFromMedia(false)} /> : null}
    </>
  );
  const picker = <input ref={input} type="file" accept={MEDIA_ACCEPT[kind]} className="sr-only" onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ""; if (chosen) void upload(chosen); }} data-testid="question-media-file" data-kind={kind} />;
  if (!media || !file) {
    if (!editable) return null;
    return (
      <div className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground" data-testid="question-media">
        <span className="mr-1">{t("slidesApp.quizzes.media")}</span>
        {(
          [
            ["picture", ImagePlus, "slidesApp.quizzes.addPicture"],
            ["audio", Music, "slidesApp.quizzes.addAudio"],
            ["video", Film, "slidesApp.quizzes.addVideo"],
          ] as const
        )
          .filter(([one]) => !kinds || kinds.includes(one))
          .map(([one, Icon, label]) => (
          <Button key={one} variant="outline" size="sm" disabled={busy} onClick={() => pick(one)} data-testid={`question-media-add-${one}`}>
            <Icon />
            {t(label)}
          </Button>
        ))}
        {library}
        {busy ? <Spinner label={t("slidesApp.quizzes.uploading")} /> : null}
        {picker}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-2" data-testid="question-media" data-kind={media.kind}>
      {media.kind === "picture" ? <img src={file.url} alt="" className="h-16 w-24 rounded bg-black object-contain" /> : media.kind === "video" ? <video src={file.url} muted preload="metadata" className="h-16 w-24 rounded bg-black object-contain" /> : <audio src={file.url} controls preload="none" className="h-9 max-w-56" />}
      <span className="flex min-w-0 flex-1 flex-col text-sm">
        <span className="truncate font-medium">{file.filename}</span>
        <span className="text-xs text-muted-foreground">{t(`slidesApp.quizzes.mediaKinds.${media.kind}`)}</span>
      </span>
      {media.kind !== "audio" ? (
        <NativeSelect value={media.fit} disabled={!editable} onChange={(event) => onChange((current) => (current.media ? { ...current, media: { ...current.media, fit: event.target.value as "contain" | "cover" } } : current))} className="h-8 w-auto" data-testid="question-media-fit">
          <option value="contain">{t("slidesApp.quizzes.mediaFit.contain")}</option>
          <option value="cover">{t("slidesApp.quizzes.mediaFit.cover")}</option>
        </NativeSelect>
      ) : null}
      {editable ? (
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => pick(media.kind)} data-testid="question-media-replace">
            {busy ? <Spinner /> : null}
            {t("slidesApp.quizzes.replaceMedia")}
          </Button>
          {library}
          <Button variant="ghost" size="sm" onClick={() => onChange((current) => (({ media: _gone, ...rest }) => rest)(current))} data-testid="question-media-remove">
            {t("slidesApp.quizzes.removeMedia")}
          </Button>
        </>
      ) : null}
      {picker}
    </div>
  );
}

/** A Puzzle's tiles (issue #702), in their right order: moved up and down, added and removed. */
function OrderTiles({ question, editable, onChange }: { question: QuizQuestion; editable: boolean; onChange: (edit: (question: QuizQuestion) => QuizQuestion) => void }) {
  const { t } = useTranslation();
  const moveTile = (at: number, by: -1 | 1) =>
    onChange((current) => {
      const choices = [...current.choices];
      const [one] = choices.splice(at, 1);
      choices.splice(at + by, 0, one!);
      return { ...current, choices };
    });
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.orderHint")}</p>
      <ol className="flex flex-col gap-2">
        {question.choices.map((choice, at) => (
          <li key={choice.id} className="flex items-center gap-2 rounded-lg p-1.5 pl-2" style={{ background: `${QUIZ_CHOICE_COLORS[at % QUIZ_CHOICE_COLORS.length]}22` }} data-testid="question-tile">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background tabular-nums">{at + 1}</span>
            <Input value={choice.text} disabled={!editable} onChange={(event) => onChange((current) => ({ ...current, choices: current.choices.map((one) => (one.id === choice.id ? { ...one, text: event.target.value.slice(0, QUIZ_LIMITS.choice) } : one)) }))} aria-label={t("slidesApp.quizzes.tile", { number: at + 1 })} className="h-8 flex-1 bg-background" data-testid="tile-text" />
            {editable ? (
              <>
                <Button variant="ghost" size="icon" className="size-8 shrink-0" disabled={at === 0} onClick={() => moveTile(at, -1)} aria-label={t("slidesApp.quizzes.tileUp")} title={t("slidesApp.quizzes.tileUp")} data-testid="tile-up">
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon" className="size-8 shrink-0" disabled={at === question.choices.length - 1} onClick={() => moveTile(at, 1)} aria-label={t("slidesApp.quizzes.tileDown")} title={t("slidesApp.quizzes.tileDown")} data-testid="tile-down">
                  <ArrowDown />
                </Button>
                {question.choices.length > 2 ? (
                  <Button variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => onChange((current) => ({ ...current, choices: current.choices.filter((one) => one.id !== choice.id) }))} aria-label={t("slidesApp.quizzes.removeTile")} title={t("slidesApp.quizzes.removeTile")} data-testid="tile-remove">
                    <X />
                  </Button>
                ) : null}
              </>
            ) : null}
          </li>
        ))}
      </ol>
      {editable && question.choices.length < QUIZ_LIMITS.choices ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onChange((current) => ({ ...current, choices: [...current.choices, { id: generateId(ID_PREFIXES.quizChoice), text: "" }] }))} data-testid="tile-add">
          <Plus />
          {t("slidesApp.quizzes.addTile")}
        </Button>
      ) : null}
    </div>
  );
}

type Slider = NonNullable<QuizQuestion["slider"]>;

/** A Slider's scale and answer (issue #702): numbers kept as typed until they make a scale. */
function SliderFields({ slider, editable, onChange }: { slider: Slider; editable: boolean; onChange: (slider: Slider) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const field = (key: "min" | "max" | "step" | "answer" | "margin", label: TextKey) => (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium">{t(label)}</span>
      <Input
        type="number"
        inputMode="decimal"
        value={draft[key] ?? String(slider[key])}
        disabled={!editable}
        onChange={(event) => {
          const text = event.target.value;
          setDraft((all) => ({ ...all, [key]: text }));
          const value = Number(text);
          if (text === "" || !Number.isFinite(value)) return;
          const next = { ...slider, [key]: value };
          // Saved once it makes a scale: from below to above, its answer on it.
          if (next.max > next.min && next.answer >= next.min && next.answer <= next.max && next.step > 0 && next.margin >= 0) onChange(next);
        }}
        onBlur={() => setDraft((all) => (({ [key]: _gone, ...rest }) => rest)(all))}
        className="h-8 w-24"
        data-testid={`slider-${key}`}
      />
    </label>
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        {field("min", "slidesApp.quizzes.sliderMin")}
        {field("max", "slidesApp.quizzes.sliderMax")}
        {field("step", "slidesApp.quizzes.sliderStep")}
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">{t("slidesApp.quizzes.sliderUnit")}</span>
          <Input value={slider.unit ?? ""} disabled={!editable} maxLength={20} onChange={(event) => onChange(event.target.value ? { ...slider, unit: event.target.value } : (({ unit: _gone, ...rest }) => rest)(slider))} className="h-8 w-24" data-testid="slider-unit" />
        </label>
        {field("answer", "slidesApp.quizzes.sliderAnswer")}
        {field("margin", "slidesApp.quizzes.sliderMargin")}
      </div>
      <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.sliderHint")}</p>
    </div>
  );
}

type Rating = NonNullable<QuizQuestion["rating"]>;

/** A Rating's scale (issue #713): 1 to 5 or 1 to 10, with words at its ends if wanted. */
function RatingFields({ rating, editable, onChange }: { rating: Rating; editable: boolean; onChange: (rating: Rating) => void }) {
  const { t } = useTranslation();
  const end = (key: "low" | "high") => (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium">{t(`slidesApp.quizzes.rating${key === "low" ? "Low" : "High"}`)}</span>
      <Input value={rating[key] ?? ""} disabled={!editable} maxLength={40} placeholder={t(`slidesApp.quizzes.rating${key === "low" ? "Low" : "High"}Placeholder`)} onChange={(event) => onChange(event.target.value ? { ...rating, [key]: event.target.value } : (({ [key]: _gone, ...rest }) => rest)(rating))} className="h-8 w-40" data-testid={`rating-${key}`} />
    </label>
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">{t("slidesApp.quizzes.ratingScale")}</span>
          <NativeSelect value={rating.max} disabled={!editable} onChange={(event) => onChange({ ...rating, max: Number(event.target.value) as Rating["max"] })} className="h-8 w-auto" data-testid="rating-max">
            {([5, 10] as const).map((max) => (
              <option key={max} value={max}>
                {t("slidesApp.quizzes.ratingTo", { max })}
              </option>
            ))}
          </NativeSelect>
        </label>
        {end("low")}
        {end("high")}
      </div>
      <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.ratingHint")}</p>
    </div>
  );
}

/** A Pin answer's right places (issue #702): dragged across its picture as boxes, each removed with its cross. */
function PinZones({ question, editable, files, onChange }: { question: QuizQuestion; editable: boolean; files: QuizFileView[]; onChange: (edit: (question: QuizQuestion) => QuizQuestion) => void }) {
  const { t } = useTranslation();
  const file = question.media?.kind === "picture" ? files.find((one) => one.id === question.media!.file) : undefined;
  const box = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<{ x: number; y: number; to: { x: number; y: number } } | null>(null);
  if (!file) return <p className="text-xs text-muted-foreground" data-testid="pin-needs-picture">{t("slidesApp.quizzes.pinNeedsPicture")}</p>;
  const zones = question.zones ?? [];
  const at = (event: React.PointerEvent) => {
    const rect = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) };
  };
  const zoneOf = (one: NonNullable<typeof drawing>): QuizZone => {
    const x = Math.min(one.x, one.to.x);
    const y = Math.min(one.y, one.to.y);
    return { x, y, w: Math.max(0.02, Math.abs(one.to.x - one.x)), h: Math.max(0.02, Math.abs(one.to.y - one.y)) };
  };
  const shown = drawing ? [...zones, zoneOf(drawing)] : zones;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.pinHint")}</p>
      <div
        ref={box}
        className={cn("relative w-full max-w-md touch-none select-none overflow-hidden rounded-lg bg-black", editable && "cursor-crosshair")}
        style={{ aspectRatio: file.width && file.height ? `${file.width} / ${file.height}` : "16 / 9" }}
        onPointerDown={(event) => {
          if (!editable || zones.length >= QUIZ_LIMITS.zones || (event.target as HTMLElement).closest("button")) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const point = at(event);
          setDrawing({ ...point, to: point });
        }}
        onPointerMove={(event) => drawing && setDrawing({ ...drawing, to: at(event) })}
        onPointerUp={() => {
          if (!drawing) return;
          const zone = zoneOf(drawing);
          setDrawing(null);
          onChange((current) => ({ ...current, zones: [...(current.zones ?? []), { x: Math.min(zone.x, 1 - zone.w), y: Math.min(zone.y, 1 - zone.h), w: zone.w, h: zone.h }] }));
        }}
        data-testid="pin-zones"
      >
        <img src={file.url} alt="" draggable={false} className="pointer-events-none size-full object-fill" />
        {shown.map((zone, index) => (
          <div key={index} className="absolute rounded border-2 border-emerald-400 bg-emerald-400/25" style={{ left: `${zone.x * 100}%`, top: `${zone.y * 100}%`, width: `${zone.w * 100}%`, height: `${zone.h * 100}%` }} data-testid="pin-zone">
            {editable && index < zones.length ? (
              <button type="button" className="absolute -right-2 -top-2 flex size-5 items-center justify-center rounded-full bg-background text-foreground shadow" onClick={() => onChange((current) => ({ ...current, zones: (current.zones ?? []).filter((_, at) => at !== index) }))} aria-label={t("slidesApp.quizzes.removeZone")} title={t("slidesApp.quizzes.removeZone")} data-testid="pin-zone-remove">
                <X className="size-3" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
