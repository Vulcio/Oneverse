import { ApiError, type MyOrganizations, type QuizDetail, type TeamSummary } from "@oneverse/core";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { apiClient } from "#/lib/api-client";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A new quiz: its name, and whose it is when one runs a team or an organisation; opened once made, or given to `onMade` (a deck putting it in). */
export function NewQuizDialog({ open, onClose, onMade, title, action }: { open: boolean; onClose: () => void; onMade?: (quiz: QuizDetail) => void; title?: string; action?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [owners, setOwners] = useState<{ teams: TeamSummary[]; organizations: MyOrganizations["organizations"] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || owners) return;
    Promise.all([apiClient.listTeams(), apiClient.listMyOrganizations()])
      .then(([teams, mine]) => setOwners({ teams: teams.filter((team) => team.currentUserRole === "ADMIN"), organizations: mine.organizations.filter((one) => one.currentUserRole === "ADMIN") }))
      .catch(() => setOwners({ teams: [], organizations: [] }));
  }, [open, owners]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const [scope, id] = owner.split(":");
      const quiz = await apiClient.createQuiz({ name: name.trim() || t("slidesApp.quizzes.untitled"), ...(scope === "team" ? { teamId: id } : scope === "organization" ? { organizationId: id } : {}) });
      setBusy(false);
      setName("");
      if (onMade) onMade(quiz);
      else await navigate({ to: "/quizzes/$quizId", params: { quizId: quiz.id } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : message(err));
      setBusy(false);
    }
  };
  const choices = owners ? [...owners.teams.map((team) => ({ value: `team:${team.id}`, label: team.name })), ...owners.organizations.map((one) => ({ value: `organization:${one.id}`, label: one.name }))] : [];
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title ?? t("slidesApp.quizzes.newTitle")}</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="quiz-name">{t("slidesApp.name")}</FieldLabel>
            <Input id="quiz-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={t("slidesApp.quizzes.untitled")} maxLength={200} autoFocus data-testid="new-quiz-name" />
          </Field>
          {choices.length > 0 ? (
            <Field>
              <FieldLabel htmlFor="quiz-owner">{t("slidesApp.owner")}</FieldLabel>
              <NativeSelect id="quiz-owner" value={owner} onChange={(event) => setOwner(event.target.value)} data-testid="new-quiz-owner">
                <option value="">{t("slidesApp.mine")}</option>
                {choices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button type="submit" disabled={busy} data-testid="new-quiz-create">
              {busy ? <Spinner /> : null}
              {action ?? t("slidesApp.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
