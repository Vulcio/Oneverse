import type { QuizDetail, QuizSummary } from "@oneverse/core";
import { ListChecks, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Spinner } from "@oneverse/ui/components/spinner";
import { apiClient } from "#/lib/api-client";
import { NewQuizDialog } from "#/components/new-quiz-dialog";

/**
 * A quiz put in a deck (issue #649): one they can see, or a new one made
 * here; the deck gets a Quiz slide showing it (or the chosen one shows it
 * instead of its own).
 */
export function QuizDialog({ open, onOpenChange, onChoose }: { open: boolean; onOpenChange: (open: boolean) => void; onChoose: (quiz: QuizDetail) => void }) {
  const { t } = useTranslation();
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  useEffect(() => {
    if (!open) return;
    apiClient
      .listQuizzes()
      .then(setQuizzes)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [open]);
  const choose = async (quizId: string) => {
    setBusy(quizId);
    try {
      onChoose(await apiClient.getQuiz(quizId));
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <Dialog open={open && !making} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("slidesApp.quizzes.insertTitle")}</DialogTitle>
            <DialogDescription>{t("slidesApp.quizzes.insertHint")}</DialogDescription>
          </DialogHeader>
          {error ? <FieldError>{error}</FieldError> : null}
          {quizzes === null && !error ? <Spinner label={t("common.loading")} /> : null}
          {quizzes?.length ? (
            <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto" data-testid="quiz-choices">
              {quizzes.map((quiz) => (
                <li key={quiz.id}>
                  <button type="button" className="flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left hover:border-primary disabled:opacity-60" disabled={busy !== null} onClick={() => void choose(quiz.id)} data-testid="quiz-choice">
                    <ListChecks className="size-4 shrink-0 text-muted-foreground" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{quiz.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{[quiz.scored ? t("slidesApp.quizzes.quiz") : t("slidesApp.quizzes.poll"), t("slidesApp.quizzes.count", { count: quiz.questions }), quiz.ownerName ?? t("slidesApp.mine")].join(" · ")}</span>
                    </span>
                    {busy === quiz.id ? <Spinner /> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <Button variant="outline" className="self-start" onClick={() => setMaking(true)} data-testid="quiz-new">
            <Plus />
            {t("slidesApp.quizzes.new")}
          </Button>
        </DialogContent>
      </Dialog>
      <NewQuizDialog
        open={open && making}
        onClose={() => setMaking(false)}
        title={t("slidesApp.quizzes.newTitle")}
        action={t("slidesApp.quizzes.create")}
        onMade={(quiz) => {
          setMaking(false);
          onChoose(quiz);
          onOpenChange(false);
        }}
      />
    </>
  );
}
