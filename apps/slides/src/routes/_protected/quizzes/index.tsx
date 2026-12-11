import type { QuizSummary } from "@oneverse/core";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ListChecks, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Spinner } from "@oneverse/ui/components/spinner";
import { NewQuizDialog } from "#/components/new-quiz-dialog";
import { browseRailItems, Rail } from "#/components/rail";
import { apiClient } from "#/lib/api-client";

/** Quizzes and polls (issue #649): one's own, one's teams' and organisations', each put in decks by Quiz slides. */
export const Route = createFileRoute("/_protected/quizzes/")({
  component: QuizzesPage,
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function QuizzesPage() {
  const { t } = useTranslation();
  const { session } = Route.useRouteContext();
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    apiClient
      .listQuizzes()
      .then(setQuizzes)
      .catch((err: unknown) => setError(message(err)));
  }, []);
  const shown = useMemo(() => {
    const words = query.trim().toLocaleLowerCase();
    return (quizzes ?? []).filter((quiz) => !words || quiz.name.toLocaleLowerCase().includes(words) || quiz.firstPrompt?.toLocaleLowerCase().includes(words));
  }, [quizzes, query]);
  return (
    <div className="flex h-dvh">
      <Rail session={session} items={browseRailItems(t, "quizzes", session)} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <label className="relative flex max-w-sm flex-1 items-center">
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
            <span className="sr-only">{t("slidesApp.quizzes.search")}</span>
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("slidesApp.quizzes.search")} className="h-9 pl-8" data-testid="quizzes-search" />
          </label>
          <span className="flex-1" />
          <Button onClick={() => setMaking(true)} data-testid="new-quiz">
            <Plus />
            <span className="max-sm:sr-only">{t("slidesApp.quizzes.new")}</span>
          </Button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-6 md:px-8">
          <h1 className="text-2xl font-semibold">{t("slidesApp.quizzes.title")}</h1>
          {error ? <FieldError>{error}</FieldError> : null}
          {quizzes === null && !error ? <Spinner label={t("common.loading")} /> : null}
          {quizzes && shown.length === 0 ? <p className="text-muted-foreground">{quizzes.length === 0 ? t("slidesApp.quizzes.none") : t("slidesApp.browse.none")}</p> : null}
          {shown.length > 0 ? (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" data-testid="quiz-list">
              {shown.map((quiz) => (
                <li key={quiz.id}>
                  <Link to="/quizzes/$quizId" params={{ quizId: quiz.id }} className="group flex h-full flex-col gap-3 rounded-xl border p-4 transition-colors hover:border-primary" data-testid="quiz-card">
                    <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                      <ListChecks className="size-4" />
                      {quiz.scored ? t("slidesApp.quizzes.quiz") : t("slidesApp.quizzes.poll")}
                    </span>
                    <span className="line-clamp-2 min-h-10 text-sm text-muted-foreground">{quiz.firstPrompt ?? ""}</span>
                    <span className="flex flex-col">
                      <span className="truncate font-medium">{quiz.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{[quiz.ownerName ?? t("slidesApp.mine"), t("slidesApp.quizzes.count", { count: quiz.questions }), t("slidesApp.browse.edited", { when: new Date(quiz.updatedAt).toLocaleDateString() })].join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </main>
      <NewQuizDialog open={making} onClose={() => setMaking(false)} />
    </div>
  );
}
