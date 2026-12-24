import type { TFunction } from "i18next";
import { ApiError } from "@oneverse/core";
import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SnapshotDiff } from "#/components/song-editor/history-tab";
import { isOpenSuggestion, suggestionVariant } from "#/components/song-editor/my-suggestions-card";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Label } from "@oneverse/ui/components/label";
import { Textarea } from "@oneverse/ui/components/textarea";
import { apiClient } from "#/lib/api-client";
import { FieldError } from "@oneverse/ui/components/field";
import { Alert, AlertTitle } from "@oneverse/ui/components/alert";
import { groupText } from "@oneverse/ui/lib/texts";

export const Route = createFileRoute("/_protected/review/suggestions/$suggestionId")({
  // Not theirs to see (or gone): home, as the review queue sends who isn't a reviewer.
  loader: async ({ context, params }) => {
    const suggestion = await apiClient.getSuggestion(params.suggestionId).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) throw redirect({ to: "/dashboard" });
      throw error;
    });
    return { session: context.session, suggestion };
  },
  component: ReviewSuggestion,
});

/**
 * A suggested change to a song (issues #74, #754), for its reviewer or who edits it: what
 * it changes, from the song as it was when it was made; what changed since
 * in the same place, which stops it; accept or decline, with a note.
 */
function ReviewSuggestion() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { session, suggestion } = Route.useLoaderData();
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const own = suggestion.proposer.id === session.userId && !session.isGlobalAdmin;
  const canAct = isOpenSuggestion(suggestion) && !own;

  async function act(kind: "accept" | "decline") {
    if (kind === "decline" && !notes.trim()) {
      setError(t("suggestions.declineNeedsNote"));
      return;
    }
    setPending(kind);
    setError(null);
    try {
      if (kind === "accept") await apiClient.acceptSuggestion(suggestion.id, notes.trim() || undefined);
      else await apiClient.declineSuggestion(suggestion.id, notes.trim());
      await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* A catalogue song's go back to Review; any other's, reviewed by who edits it (issue #754), to the song. */}
      {suggestion.song.ownerScope === "GLOBAL" ? (
        <Button variant="ghost" size="sm" className="self-start" render={<Link to="/review" />}>
          <ArrowLeft />
          {t("review.back")}
        </Button>
      ) : (
        <Button variant="ghost" size="sm" className="self-start" render={<Link to="/library/$songVersionId" params={{ songVersionId: suggestion.song.id }} />}>
          <ArrowLeft />
          {suggestion.song.title}
        </Button>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">
            <Link to="/library/$songVersionId" params={{ songVersionId: suggestion.song.id }} className="hover:underline">
              {suggestion.song.title}
            </Link>
          </h1>
          <p className="text-sm text-muted-foreground">
            {[t("suggestions.by", { name: suggestion.proposer.displayName }), new Date(suggestion.createdAt).toLocaleDateString(i18n.language)].join(" · ")}
          </p>
        </div>
        <Badge variant={suggestionVariant(suggestion.state)}>{t(`suggestions.state${suggestion.state}`)}</Badge>
      </div>

      {suggestion.description ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("suggestions.theirMessage")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">{suggestion.description}</CardContent>
        </Card>
      ) : null}

      <Card data-testid="suggestion-changes">
        <CardHeader>
          <CardTitle>{t("suggestions.whatChanges")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {suggestion.conflicts.length > 0 ? (
            <Alert variant="destructive" data-testid="suggestion-conflicts">
              <AlertTitle>
              {t("suggestions.conflicts", { parts: suggestion.conflicts.map((part) => partLabel(part, t)).join(", ") })}
            </AlertTitle>
            </Alert>
          ) : null}
          <SnapshotDiff before={suggestion.base} after={suggestion.proposed} showLabel={t("suggestions.showSong")} />
        </CardContent>
      </Card>

      {suggestion.reviewNotes ? (
        <p className="text-sm">
          <span className="font-medium">{t("suggestions.reviewerNote")} </span>
          {suggestion.reviewNotes}
        </p>
      ) : null}

      {canAct ? (
        <Card>
          <CardContent className="flex flex-col gap-3">
            <Label htmlFor="suggestion-notes">{t("suggestions.noteLabel")}</Label>
            <Textarea id="suggestion-notes" className="min-h-16" value={notes} onChange={(event) => setNotes(event.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void act("accept")} disabled={pending !== null || suggestion.conflicts.length > 0}>
                {pending === "accept" ? t("suggestions.accepting") : t("suggestions.accept")}
              </Button>
              <Button variant="outline" onClick={() => void act("decline")} disabled={pending !== null}>
                {pending === "decline" ? t("suggestions.declining") : t("suggestions.decline")}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : own && isOpenSuggestion(suggestion) ? (
        <p className="text-sm text-muted-foreground">{t("suggestions.ownHint")}</p>
      ) : null}
      {error ? (
        <FieldError>
          {error}
        </FieldError>
      ) : null}
    </div>
  );
}

/** "chart", "details.title", "defaults.key", "credits" as the song page names them. */
function partLabel(part: string, t: TFunction): string {
  if (part === "chart") return t("history.headings.chart");
  if (part === "credits") return t("history.headings.credits");
  const field = part.slice(part.indexOf(".") + 1);
  if (field === "durationSeconds") return t("songEditor.fields.duration");
  if (field === "copyrightYear" || field === "publisher") return t(`history.fields.${field}`);
  return groupText(t, "songEditor.fields", field);
}
