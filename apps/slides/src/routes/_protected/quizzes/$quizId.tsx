import { ApiError, changeQuizQuestionKind, deckQuizSlide, deckTemplateLook, generateId, ID_PREFIXES, newQuizQuestion, QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, QUIZ_LIMITS, QUIZ_QUESTION_KINDS, QUIZ_TIMES, quizStep, quizStepOf, type QuizDetail, type QuizDocument, type QuizFileView, type QuizMediaKind, type QuizQuestion, type QuizQuestionKind } from "@oneverse/core";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowDown, ArrowLeft, ArrowUp, Check, Film, ImagePlus, Music, Plus, Trash2, X } from "lucide-react";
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
import { browseRailItems, Rail } from "#/components/rail";
import { apiClient } from "#/lib/api-client";

/** A quiz's questions (issue #649), edited and saved as they change, beside a preview of its Quiz slide. */
export const Route = createFileRoute("/_protected/quizzes/$quizId")({
  component: QuizEditor,
});

const SAVE_AFTER_MS = 600;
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
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [focused, setFocused] = useState(0);
  const [phase, setPhase] = useState<"asking" | "results">("asking");
  const [deleting, setDeleting] = useState(false);
  const latest = useRef<QuizDocument | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const changedSince = useRef(false);
  const words = useMemo(() => ({ true: t("slidesApp.quizzes.trueWord"), false: t("slidesApp.quizzes.falseWord") }), [t]);

  const opened = useCallback((next: QuizDetail) => {
    setQuiz(next);
    setDoc(next.document);
    latest.current = next.document;
    changedSince.current = false;
    setDirty(false);
  }, []);
  useEffect(() => {
    apiClient
      .getQuiz(quizId)
      .then(opened)
      .catch((err: unknown) => setError(err instanceof ApiError && err.status === 404 ? t("slidesApp.notFound") : message(err)));
  }, [quizId, opened, t]);

  const save = useCallback(async () => {
    if (inFlight.current || !latest.current) return;
    inFlight.current = true;
    changedSince.current = false;
    setSaving(true);
    try {
      const saved = await apiClient.updateQuiz(quizId, { document: latest.current });
      if (changedSince.current) {
        // Changed while it was saving: the next save goes from the revision just saved.
        latest.current = { ...latest.current, revision: saved.document.revision };
        setQuiz({ ...saved, document: latest.current });
      } else {
        latest.current = saved.document;
        setQuiz(saved);
        setDoc(saved.document);
        setDirty(false);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "QUIZ_CHANGED") {
        toast(t("slidesApp.quizzes.changed"));
        opened(await apiClient.getQuiz(quizId));
      } else {
        toast.error(message(err));
      }
    } finally {
      inFlight.current = false;
      setSaving(false);
      if (changedSince.current) void save();
    }
  }, [quizId, opened, t]);

  /** A change: shown at once, saved a moment after the last one. */
  const change = useCallback(
    (edit: (document: QuizDocument) => QuizDocument) => {
      if (!latest.current) return;
      const next = edit(latest.current);
      latest.current = next;
      changedSince.current = true;
      setDoc(next);
      setDirty(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    [save],
  );
  // What isn't saved yet is saved on leaving.
  useEffect(
    () => () => {
      if (timer.current && changedSince.current && latest.current) void apiClient.updateQuiz(quizId, { document: latest.current }).catch(() => undefined);
    },
    [quizId],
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
  const per = doc?.settings.results === "after" ? 2 : 1;
  const step = doc ? quizStepOf(doc, shownIndex, phase) : 1;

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
          <span className="text-xs text-muted-foreground" data-testid="quiz-save-state">
            {saving || dirty ? t("slidesApp.quizzes.saving") : t("slidesApp.quizzes.saved")}
          </span>
          <span className="flex-1" />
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
            <ol className="flex flex-col gap-3" data-testid="quiz-questions">
              {doc.questions.map((question, index) => (
                <li key={question.id}>
                  <QuestionCard
                    question={question}
                    index={index}
                    count={doc.questions.length}
                    editable={editable}
                    focused={index === shownIndex}
                    words={words}
                    quizId={quizId}
                    files={quiz.files}
                    onFile={(file) => setQuiz((current) => (current ? { ...current, files: [...current.files, file] } : current))}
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
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" className="self-start" data-testid="quiz-add" />}>
                  <Plus />
                  {t("slidesApp.quizzes.add")}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {QUIZ_QUESTION_KINDS.map((kind) => (
                    <DropdownMenuItem key={kind} onClick={() => add(kind)} data-testid={`quiz-add-${kind}`}>
                      {t(`slidesApp.quizzes.kinds.${kind}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
          {/* Its Quiz slide, at the question being edited: asked, or with its results (samples until people answer). */}
          <aside className="flex shrink-0 flex-col gap-2 border-l bg-muted/30 p-4 lg:w-[26rem] max-lg:border-b max-lg:border-l-0" data-testid="quiz-preview">
            <div className="flex items-center gap-2">
              <h2 className="flex-1 text-sm font-medium">{t("slidesApp.quizzes.preview")}</h2>
              {per === 2 ? (
                <div className="flex rounded-md border p-0.5 text-xs" role="group">
                  {(["asking", "results"] as const).map((one) => (
                    <button key={one} type="button" className={cn("rounded px-2 py-1", phase === one && "bg-background font-medium shadow-sm")} aria-pressed={phase === one} onClick={() => setPhase(one)} data-testid={`quiz-preview-${one}`}>
                      {t(one === "asking" ? "slidesApp.quizzes.asking" : "slidesApp.quizzes.resultsStep")}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="relative aspect-video w-full overflow-hidden rounded-lg border bg-black">{doc.questions.length ? <DeckSlideView deck={{ size: PREVIEW_SIZE }} slide={slide} look={look} step={step} /> : null}</div>
            {doc.questions.length && quizStep(doc, step)?.phase === "results" ? <p className="text-xs text-muted-foreground">{t("screens.quizSlide.sample")}</p> : null}
          </aside>
        </div>
      </main>
    </div>
  );
}

function QuestionCard({
  question,
  index,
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
  const scored = question.choices.some((choice) => choice.correct);
  return (
    <section className={cn("flex flex-col gap-3 rounded-xl border bg-background p-4", focused && "border-primary ring-1 ring-primary")} onFocusCapture={onFocus} onPointerDown={onFocus} data-testid="quiz-question" data-kind={question.kind}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-full bg-muted text-sm font-semibold tabular-nums">{index + 1}</span>
        <NativeSelect value={question.kind} disabled={!editable} onChange={(event) => onChange((current) => changeQuizQuestionKind(current, event.target.value as QuizQuestionKind, words))} aria-label={t("slidesApp.quizzes.kindLabel")} className="h-8 w-auto" data-testid="question-kind">
          {QUIZ_QUESTION_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`slidesApp.quizzes.kinds.${kind}`)}
            </option>
          ))}
        </NativeSelect>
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
      <Textarea value={question.prompt} disabled={!editable} onChange={(event) => onChange((current) => ({ ...current, prompt: event.target.value.slice(0, QUIZ_LIMITS.prompt) }))} placeholder={t("slidesApp.quizzes.promptPlaceholder")} aria-label={t("slidesApp.quizzes.prompt")} rows={2} className="resize-none text-base" data-testid="question-prompt" />
      <QuestionMedia question={question} editable={editable} quizId={quizId} files={files} onFile={onFile} onChange={onChange} />
      {question.kind !== "text" ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {question.choices.map((choice, at) => (
            <li key={choice.id} className="flex items-center gap-2 rounded-lg p-1.5 pl-2" style={{ background: `${QUIZ_CHOICE_COLORS[at % QUIZ_CHOICE_COLORS.length]}22` }} data-testid="question-choice">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: QUIZ_CHOICE_COLORS[at % QUIZ_CHOICE_COLORS.length] }} aria-hidden>
                {QUIZ_CHOICE_LETTERS[at]}
              </span>
              <Input value={choice.text} disabled={!editable || question.kind === "truefalse"} onChange={(event) => onChange((current) => ({ ...current, choices: current.choices.map((one) => (one.id === choice.id ? { ...one, text: event.target.value.slice(0, QUIZ_LIMITS.choice) } : one)) }))} aria-label={t("slidesApp.quizzes.choice", { letter: QUIZ_CHOICE_LETTERS[at] })} className="h-8 flex-1 bg-background" data-testid="choice-text" />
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
      {question.kind !== "text" && !scored ? <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.pollHint")}</p> : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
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
      </div>
    </section>
  );
}

const MEDIA_ACCEPT: Record<QuizMediaKind, string> = {
  picture: "image/jpeg,image/png,image/webp,image/avif,image/gif",
  audio: "audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/wav,audio/webm,audio/flac,.mp3,.m4a,.aac,.ogg,.wav,.flac",
  video: "video/mp4,video/webm",
};

/** A question's picture, sound or video (issue #700): added, seen, replaced or taken off. Its file stays with the quiz. */
function QuestionMedia({ question, editable, quizId, files, onFile, onChange }: { question: QuizQuestion; editable: boolean; quizId: string; files: QuizFileView[]; onFile: (file: QuizFileView) => void; onChange: (edit: (question: QuizQuestion) => QuizQuestion) => void }) {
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
        ).map(([one, Icon, label]) => (
          <Button key={one} variant="outline" size="sm" disabled={busy} onClick={() => pick(one)} data-testid={`question-media-add-${one}`}>
            <Icon />
            {t(label)}
          </Button>
        ))}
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
          <Button variant="ghost" size="sm" onClick={() => onChange((current) => (({ media: _gone, ...rest }) => rest)(current))} data-testid="question-media-remove">
            {t("slidesApp.quizzes.removeMedia")}
          </Button>
        </>
      ) : null}
      {picker}
    </div>
  );
}
