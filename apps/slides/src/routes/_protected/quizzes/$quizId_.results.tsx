import { ApiError, QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, type QuizRunResults, type QuizRunSummary } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Download, EyeOff, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { FieldError } from "@oneverse/ui/components/field";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { cn } from "@oneverse/ui/lib/utils";
import { browseRailItems, Rail } from "#/components/rail";
import { apiClient } from "#/lib/api-client";

/**
 * A quiz's results (issue #711): the times it was played, and for the one
 * picked, its players ranked and each question's answers counted, with the
 * spreadsheet to download and a way to delete them.
 */
export const Route = createFileRoute("/_protected/quizzes/$quizId_/results")({
  validateSearch: (search: Record<string, unknown>): { run?: string } => ({ ...(typeof search.run === "string" && search.run ? { run: search.run } : {}) }),
  component: QuizResults,
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function QuizResults() {
  const { t, i18n } = useTranslation();
  const { session } = Route.useRouteContext();
  const { quizId } = Route.useParams();
  const { run: picked } = Route.useSearch();
  const navigate = useNavigate();
  const [runs, setRuns] = useState<QuizRunSummary[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<QuizRunResults | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    Promise.all([apiClient.getQuiz(quizId), apiClient.listQuizRuns(quizId)])
      .then(([quiz, list]) => {
        setName(quiz.name);
        setRuns(list);
      })
      .catch((err: unknown) => setError(err instanceof ApiError && err.status === 404 ? t("slidesApp.notFound") : message(err)));
  }, [quizId, t]);
  // The newest played, until one is picked.
  const runId = picked ?? runs?.find((run) => run.players > 0)?.id ?? runs?.[0]?.id;
  useEffect(() => {
    setResults(null);
    if (!runId) return;
    let current = true;
    apiClient
      .getQuizRunResults(runId)
      .then((found) => current && setResults(found))
      .catch((err: unknown) => current && toast.error(message(err)));
    return () => {
      current = false;
    };
  }, [runId]);

  const when = (iso: string) => new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  const download = async () => {
    if (!results) return;
    try {
      const blob = await apiClient.exportQuizRunResults(results.run.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${results.quizName} ${results.run.createdAt.slice(0, 10)}.csv`.replace(/[\\/:*?"<>|]/g, "-");
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(message(err));
    }
  };
  // A word kept off the screens and phones, or shown again (issue #713), then the words as the server counts them.
  const hide = async (questionId: string, word: string, hidden: boolean) => {
    if (!results) return;
    try {
      await apiClient.hideQuizWord(results.run.id, { questionId, word, hidden });
      setResults(await apiClient.getQuizRunResults(results.run.id));
    } catch (err) {
      toast.error(message(err));
    }
  };
  const remove = async () => {
    if (!results) return;
    setDeleting(true);
    try {
      await apiClient.deleteQuizRun(results.run.id);
      setRuns((list) => list?.filter((run) => run.id !== results.run.id) ?? null);
      await navigate({ to: "/quizzes/$quizId/results", params: { quizId }, search: {} });
    } catch (err) {
      toast.error(message(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex h-dvh">
      <Rail session={session} items={browseRailItems(t, "quizzes", session)} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
          <Button variant="ghost" size="icon" render={<Link to="/quizzes/$quizId" params={{ quizId }} aria-label={t("slidesApp.quizResults.back")} data-testid="quiz-results-back" />}>
            <ArrowLeft />
          </Button>
          <h1 className="truncate font-medium">{t("slidesApp.quizResults.title", { name })}</h1>
        </header>
        {error ? (
          <div className="p-6">
            <FieldError>{error}</FieldError>
          </div>
        ) : !runs ? (
          <div className="p-6">
            <Spinner label={t("common.loading")} />
          </div>
        ) : runs.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground" data-testid="quiz-results-none">
            {t("slidesApp.quizResults.none")}
          </p>
        ) : (
          <div className="flex min-h-0 flex-1 max-md:flex-col">
            {/* The times it was played, newest first. */}
            <nav className="flex shrink-0 flex-col gap-1 overflow-y-auto border-r p-3 md:w-72 max-md:max-h-48 max-md:border-r-0 max-md:border-b" aria-label={t("slidesApp.quizResults.runs")} data-testid="quiz-results-runs">
              {runs.map((run) => (
                <Link
                  key={run.id}
                  to="/quizzes/$quizId/results"
                  params={{ quizId }}
                  search={{ run: run.id }}
                  className={cn("flex flex-col rounded-md px-3 py-2 text-sm hover:bg-muted", run.id === runId && "bg-muted font-medium")}
                  aria-current={run.id === runId ? "page" : undefined}
                  data-testid="quiz-results-run"
                  data-run={run.id}
                >
                  <span>{when(run.createdAt)}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {[run.from ? (run.from.name ?? t(run.from.kind === "set" ? "slidesApp.quizResults.aSet" : "slidesApp.quizResults.aDeck")) : null, t("slidesApp.quizResults.players", { count: run.players }), run.open ? t("slidesApp.quizResults.playing") : null].filter(Boolean).join(" · ")}
                  </span>
                </Link>
              ))}
            </nav>
            <div className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6">{results ? <RunResults results={results} when={when} onDownload={() => void download()} onDelete={() => void remove()} deleting={deleting} onHide={(questionId, word, hidden) => void hide(questionId, word, hidden)} /> : runId ? <Spinner label={t("common.loading")} /> : null}</div>
          </div>
        )}
      </main>
    </div>
  );
}

function RunResults({ results, when, onDownload, onDelete, deleting, onHide }: { results: QuizRunResults; when: (iso: string) => string; onDownload: () => void; onDelete: () => void; deleting: boolean; onHide: (questionId: string, word: string, hidden: boolean) => void }) {
  const { t } = useTranslation();
  const { run } = results;
  return (
    <div className="flex max-w-4xl flex-col gap-6" data-testid="quiz-results-detail" data-run={run.id}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h2 className="text-lg font-semibold">{when(run.createdAt)}</h2>
          <p className="text-sm text-muted-foreground">
            {[run.host ? t("slidesApp.quizResults.ranBy", { name: run.host }) : null, t("slidesApp.quizResults.code", { code: run.code }), t("slidesApp.quizResults.players", { count: run.players })].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onDownload} disabled={run.players === 0} data-testid="quiz-results-csv">
          <Download />
          {t("slidesApp.quizResults.csv")}
        </Button>
        {run.open ? (
          <span className="text-xs text-muted-foreground">{t("slidesApp.quizResults.endFirst")}</span>
        ) : (
          <div data-testid="quiz-results-delete">
            <ConfirmButton label={<><Trash2 /> {t("slidesApp.quizResults.delete")}</>} confirmLabel={t("slidesApp.quizResults.deleteConfirm")} busyLabel={t("slidesApp.quizResults.deleting")} cancelLabel={t("common.cancel")} busy={deleting} onConfirm={onDelete} />
          </div>
        )}
      </div>

      {/* A quiz with no points (polls, clouds, ratings, issue #713) has no one to rank. */}
      {results.questions.some((question) => question.right !== null) ? (
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t("slidesApp.quizResults.ranking")}</h3>
        {results.players.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("slidesApp.quizResults.nobody")}</p>
        ) : (
          <table className="w-full text-sm" data-testid="quiz-results-players">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="w-12 py-1 font-normal">#</th>
                <th className="py-1 font-normal">{t("slidesApp.quizResults.name")}</th>
                <th className="py-1 text-right font-normal">{t("slidesApp.quizResults.right")}</th>
                <th className="py-1 text-right font-normal">{t("slidesApp.quizResults.score")}</th>
              </tr>
            </thead>
            <tbody>
              {results.players.map((player) => (
                <tr key={player.id} className="border-t" data-testid="quiz-results-player" data-place={player.place}>
                  <td className="py-1.5 font-semibold tabular-nums">{player.place}</td>
                  <td className="py-1.5">{player.name}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {player.right} / {results.questions.length}
                  </td>
                  <td className="py-1.5 text-right font-medium tabular-nums">{player.score.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-medium">{t("slidesApp.quizResults.questions")}</h3>
        {results.questions.map((question) => (
          <article key={question.id} className="flex flex-col gap-2 rounded-lg border p-3" data-testid="quiz-results-question" data-question={question.id}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h4 className="font-medium">
                {question.number}. {question.prompt || t("slidesApp.quizResults.noPrompt")}
              </h4>
              <span className="text-xs text-muted-foreground" data-testid="quiz-results-answered" data-count={question.answered}>
                {[t("slidesApp.quizResults.answered", { count: question.answered }), question.right !== null ? t("slidesApp.quizResults.gotRight", { count: question.right }) : null, question.averageMs !== null ? t("slidesApp.quizResults.time", { seconds: (question.averageMs / 1000).toFixed(1) }) : null].filter(Boolean).join(" · ")}
              </span>
              {question.anonymous ? (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <EyeOff className="size-3" aria-hidden />
                  {t("slidesApp.quizResults.anonymous")}
                </span>
              ) : null}
            </div>
            {question.choices.length ? (
              <ul className="flex flex-col gap-1">
                {question.choices.map((choice, index) => {
                  const share = question.answered ? choice.count / question.answered : 0;
                  return (
                    <li key={choice.id} className="flex items-center gap-2 text-sm" data-choice={QUIZ_CHOICE_LETTERS[index]} data-count={choice.count}>
                      <span className="flex size-5 shrink-0 items-center justify-center rounded text-[10px] font-bold text-white" style={{ background: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length] }}>
                        {question.kind === "order" ? index + 1 : QUIZ_CHOICE_LETTERS[index]}
                      </span>
                      <span className={cn("w-48 shrink-0 truncate", question.kind !== "order" && choice.correct && "font-medium")}>
                        {choice.text}
                        {question.kind !== "order" && choice.correct ? " ✓" : ""}
                      </span>
                      <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${share * 100}%`, background: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length] }} />
                      </span>
                      <span className="w-10 shrink-0 text-right tabular-nums">{choice.count}</span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {question.kind === "order" ? <p className="text-xs text-muted-foreground">{t("slidesApp.quizResults.orderHint")}</p> : null}
            {question.words.length ? (
              <ul className="flex flex-wrap gap-1.5" data-testid="quiz-results-words">
                {question.words.map((one) => (
                  <li key={one.word} className={cn("flex items-center gap-1 rounded-full bg-muted py-0.5 pr-0.5 pl-2.5 text-sm", one.hidden && "text-muted-foreground")} data-testid="quiz-results-word" data-word={one.word} data-count={one.count} data-hidden={one.hidden || undefined}>
                    <span className={cn(one.hidden && "line-through")}>{one.word}</span>
                    {one.count > 1 ? <span className="text-xs text-muted-foreground tabular-nums">×{one.count}</span> : null}
                    <Button variant="ghost" size="sm" className="h-6 rounded-full px-2 text-xs" onClick={() => onHide(question.id, one.word, !one.hidden)} data-testid={one.hidden ? "quiz-results-word-show" : "quiz-results-word-hide"}>
                      {t(one.hidden ? "slidesApp.quizResults.showAgain" : "slidesApp.quizResults.hide")}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            {question.kind === "rating" && question.values.length ? (
              <p className="text-sm" data-testid="quiz-results-average">
                {t("slidesApp.quizResults.average", { value: (question.values.reduce((sum, one) => sum + one, 0) / question.values.length).toLocaleString(undefined, { maximumFractionDigits: 1 }) })}
              </p>
            ) : null}
            {question.values.length ? <p className="text-sm text-muted-foreground">{t("slidesApp.quizResults.values", { values: question.values.map((value) => value.toLocaleString()).join(", ") })}</p> : null}
          </article>
        ))}
      </section>
    </div>
  );
}
