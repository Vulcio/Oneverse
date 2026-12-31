import { ApiError, editableSegments, keptSetDetail, onlineOrKept, type SetlistDetail, type SetlistItem, type TeamSummary } from "@oneverse/core";
import { DatePicker } from "@oneverse/ui/components/date-picker";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { MonitorPlay, RotateCcw } from "lucide-react";
import { watchSet } from "@oneverse/app/set-watch";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { SyncControl } from "#/components/sync-control";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { apiClient } from "#/lib/api-client";
import { deviceStorage, useKeepSet } from "#/lib/offline-data";
import { useMode } from "#/lib/mode";
import { clearSetProgress, resumeItemOf, setProgressOf } from "#/lib/set-progress";
import { useShownSetProgress } from "#/lib/sync-client";
import { announceSetChanged, formatSetDate, setOwnerLabel, setlistTitle } from "#/lib/setlists";
import { AddToSet } from "@oneverse/planning/components/add-to-set";
import { AddSegment, TheirSegments } from "@oneverse/planning/components/set-segments";
import { SetSongList } from "./-set-song-list";
import { ShareCard } from "./-share-card";
import { ShowOnScreenButton } from "#/components/show-on-screen";
import { PhoneSharingButton } from "@oneverse/operator/components/phone-sharing";
import { usePhoneSharing } from "#/lib/operator-host";
import { SetExportButton } from "#/components/set-export";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { OfflinePinButton } from "#/components/offline-pin-button";
import { FieldError } from "@oneverse/ui/components/field";
import { SpeakerFilesCard } from "@oneverse/planning/components/speaker-files";
import { SetAvailabilityCard } from "@oneverse/planning/components/set-availability";
import { SetRehearsals } from "@oneverse/planning/components/rehearsals";
import { AskToEditSet, SetEditRequestsCard } from "@oneverse/planning/components/set-edit-requests";

export const Route = createFileRoute("/_protected/sets/$setlistId")({
  // `?overview=true`: the set's own page, in Live too (issue #939), where opening a set otherwise goes to its song.
  validateSearch: (search: Record<string, unknown>): { overview?: true } => (search.overview === true ? { overview: true } : {}),
  // Null when the set doesn't exist or isn't visible to this user (the API
  // doesn't tell the two apart).
  // Offline, the copy kept on the device (issue #50).
  loader: ({ params }) =>
    onlineOrKept(
      () =>
        apiClient.getSetlist(params.setlistId).catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        }),
      () => keptSetDetail(deviceStorage(), params.setlistId),
    ),
  component: SetRoute,
});

function SetRoute() {
  const { t } = useTranslation();
  const loaded = Route.useLoaderData();
  const { offline } = Route.useRouteContext();
  useKeepSet(loaded?.id);
  if (!loaded) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-2xl font-semibold">{t("sets.notFoundTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("sets.notFoundDescription")}</p>
        <Button variant="outline" render={<Link to="/sets" />}>{t("sets.backToSets")}</Button>
      </div>
    );
  }
  return <SetOrLive loaded={offline ? { ...loaded, canEdit: false, segments: loaded.segments?.map((segment) => ({ ...segment, canEdit: false })) } : loaded} />;
}

/** In Live, a set opens straight into Live (issue #153): at the song last played there, else its first - unless its page was asked for, by its name. */
function SetOrLive({ loaded }: { loaded: SetlistDetail }) {
  const { mode } = useMode();
  const navigate = useNavigate();
  const { overview } = Route.useSearch();
  const live = mode === "live" && !overview && loaded.items.length > 0;
  useEffect(() => {
    // Read here, from the device: straight after hydration the hook's value may not have caught up yet.
    const itemId = resumeItemOf(setProgressOf(loaded.id), loaded.items.map((item) => item.id));
    if (live && itemId) void navigate({ to: "/sets/$setlistId/live/$itemId", params: { setlistId: loaded.id, itemId }, replace: true });
  }, [live, loaded, navigate]);
  if (live) return null;
  return <SetPage loaded={loaded} />;
}

function SetPage({ loaded }: { loaded: SetlistDetail }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { session, teams, offline } = Route.useRouteContext();
  const [set, setSet] = useState<SetlistDetail>(loaded);
  const [error, setError] = useState<string | null>(null);
  const phones = usePhoneSharing(set.id);
  // Where it got to in Live (issue #153): Live picks up there.
  // Following the leader in a session: the songs they played, and only they start from the top (issue #200).
  const { progress, shared: playedShared } = useShownSetProgress(set.id);

  // Re-sync after navigating to another set or a router.invalidate().
  useEffect(() => setSet(loaded), [loaded]);
  // Changed elsewhere - its running order in the Oneverse app (issue #521), another device - read again, Sync play or not.
  useEffect(() => {
    if (offline) return;
    return watchSet(set.id, () => void apiClient.getSetlist(set.id).then(setSet, () => {}));
  }, [set.id, offline]);

  /** Every item mutation returns the updated set. */
  async function apply(change: Promise<SetlistDetail>, rollback?: SetlistDetail) {
    setError(null);
    try {
      const changed = await change;
      setSet(changed);
      announceSetChanged(changed);
    } catch (err) {
      if (rollback) {
        setSet(rollback);
        announceSetChanged(rollback);
      }
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  /** An item added: the sidebar's list of the set follows too. */
  function added(changed: SetlistDetail) {
    setSet(changed);
    announceSetChanged(changed);
  }

  function reorder(changed: SetlistDetail, ids: string[]) {
    const previous = set;
    added(changed);
    void apply(apiClient.reorderSetlistItems(set.id, ids), previous);
  }

  const subtitle = [set.name && set.eventDate ? formatSetDate(set.eventDate, i18n.language, "long") : null, setOwnerLabel(set, t)]
    .filter(Boolean)
    .join(" · ");

  const ownership = {
    currentUserId: session.userId,
    onRequest: (itemId: string) => void apply(apiClient.requestSongOwnership(set.id, itemId)),
    onDecide: (requestId: string, accept: boolean) =>
      void apply(
        (accept ? apiClient.acceptOwnershipRequest(requestId) : apiClient.declineOwnershipRequest(requestId)).then(() =>
          apiClient.getSetlist(set.id),
        ),
      ),
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            {setlistTitle(set, t, i18n.language)}
            {set.isGuest ? <Badge variant="muted">{t("sets.guestBadge")}</Badge> : null}
          </h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OfflinePinButton kind="SET" targetId={set.id} />
          {/* Print it, or send it as a PDF or ChordPro files (issue #34), not for everyone yet. */}
          {session.features?.includes("setExport") ? <SetExportButton set={set} /> : null}
          {/* Sync play (issue #13). */}
          <SyncControl setId={set.id} />
          {progress && !playedShared ? (
            <Button variant="outline" onClick={() => clearSetProgress(set.id)} data-testid="set-progress-clear">
              <RotateCcw />
              {t("sets.fromTheTop")}
            </Button>
          ) : null}
          {/* On a screen paired before, with one tap (issue #786). */}
          {set.canEdit ? <ShowOnScreenButton setId={set.id} /> : null}
          {/* Its public page (issue #818), for anyone with the link. */}
          {set.canEdit && phones ? <PhoneSharingButton sharing={phones} title={setlistTitle(set, t, i18n.language)} /> : null}
          {/* The operator's view (issues #269, #358): the screens, their slides, timers and messages. */}
          {set.canEdit ? (
            <Button variant="outline" render={<Link to="/sets/$setlistId/operate" params={{ setlistId: set.id }} />} data-testid="set-operate">
              <MonitorPlay />
              {t("screens.operator.open")}
            </Button>
          ) : null}
          {set.isGuest && set.canLeave !== false ? <LeaveSetButton setlistId={set.id} /> : null}
        </div>
      </div>

      {set.isGuest ? (
        <p className="text-sm text-muted-foreground">
          {set.canEdit
            ? (set.teamName ?? set.organizationName)
              ? t("sets.guestEditsTeam", { team: set.teamName ?? set.organizationName ?? "" })
              : t("sets.guestEdits", { name: set.ownerName ?? "" })
            : (set.teamName ?? set.organizationName)
              ? t("sets.guestReadOnlyTeam", { team: set.teamName ?? set.organizationName ?? "" })
              : t("sets.guestReadOnly", { name: set.ownerName ?? "" })}
        </p>
      ) : !set.canEdit ? (
        <div className="flex flex-col gap-2">
          {editableSegments(set).length > 0 ? <TheirSegments set={set} /> : <p className="text-sm text-muted-foreground">{t("sets.readOnly")}</p>}
          {/* A date's set one only views (issue #578): ask those who edit it. */}
          {set.canAskToEdit ? <AskToEditSet setlistId={set.id} request={set.myEditRequest} onAsked={async () => setSet(await apiClient.getSetlist(set.id))} /> : null}
        </div>
      ) : null}

      {/* With room (issue #177): the set's songs, with what adds to them, and beside them sharing and its details. */}
      <div className="grid grid-cols-1 items-start gap-6 @6xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("sets.songs")}</CardTitle>
          <SungSummary items={set.items} />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {set.items.length === 0 && !set.segments?.length ? (
            <p className="text-sm text-muted-foreground">{t("sets.emptySet")}</p>
          ) : (
            <SetSongList
              set={set}
              features={session.features}
              progress={progress}
              ownership={ownership}
              onReorder={reorder}
              onChangeItem={(itemId, change) => void apply(apiClient.updateSetlistItem(set.id, itemId, change))}
              onRemoveItem={(itemId) => void apply(apiClient.removeSetlistItem(set.id, itemId))}
              onAnswered={setSet}
              onChanged={added}
              onError={setError}
              teamName={set.teamName ?? null}
            />
          )}
          {/* Songs, text, passages, decks and quizzes (issue #803): one button, as in the Oneverse app. */}
          {set.canEdit || editableSegments(set).length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <AddToSet set={set} features={session.features} onAdded={added} />
              {set.canEdit ? <AddSegment set={set} onChanged={added} /> : null}
            </div>
          ) : null}
          {error ? <FieldError>{error}</FieldError> : null}
        </CardContent>
      </Card>

      {/* The rehearsals of the date it was made for (issue #635), for everyone who sees it. */}
      {set.fromEvent ? <SetRehearsals setlistId={set.id} /> : null}
      {/* What the date's speakers sent (issue #526). */}
      {set.fromEvent ? <SpeakerFilesCard of={{ setlistId: set.id }} set={set} onAdded={added} /> : null}

      {set.canEdit ? (
        <div className="flex flex-col gap-6">
          {/* Who can play on the date it was made for (issue #520). */}
          {set.fromEvent && set.teamId && set.canShare !== false ? <SetAvailabilityCard setlistId={set.id} /> : null}
          {/* Those asking to edit it (issue #578), for the people who edit it through its date. */}
          {set.fromEvent && set.canShare !== false ? <SetEditRequestsCard setlistId={set.id} /> : null}
          {set.canShare !== false ? <ShareCard setlistId={set.id} ownerTeamId={set.teamId} title={setlistTitle(set, t, i18n.language)} /> : null}
          <DetailsCard
            set={set}
            teams={teams}
            onSaved={async (updated) => {
              setSet(updated);
              // The sidebar lists sets by title.
              await router.invalidate();
            }}
          />
        </div>
      ) : null}
      </div>
    </div>
  );
}

function LeaveSetButton({ setlistId }: { setlistId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setPending(true);
    setError(null);
    try {
      await apiClient.leaveSetlist(setlistId);
      // Leave the page first: refreshing it in place would reload a set that's no longer ours.
      await navigate({ to: "/sets" });
      await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
        {t("sets.leaveSet")}
      </Button>
      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sets.confirmLeave")}</DialogTitle>
            <DialogDescription>{t("sets.confirmLeaveDescription")}</DialogDescription>
          </DialogHeader>
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
              {t("sets.cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void leave()} disabled={pending}>
              {pending ? t("sets.leaving") : t("sets.leaveSet")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Moves the set to a team the user admins, to an organisation whose sets they
 * manage (issue #1037), or makes it their personal set - after a confirm step.
 */
function OwnerField({
  set,
  teams,
  onMoved,
}: {
  set: SetlistDetail;
  teams: TeamSummary[];
  onMoved: (set: SetlistDetail) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const adminTeams = teams.filter((team) => team.currentUserRole === "ADMIN");
  // A team set viewed by a global admin who isn't one of that team's admins.
  const options =
    set.teamId && !adminTeams.some((team) => team.id === set.teamId)
      ? [...adminTeams, { id: set.teamId, name: set.teamName ?? set.teamId }]
      : adminTeams;
  const organizations = set.organizationId && !set.organizations?.some((one) => one.id === set.organizationId) ? [...(set.organizations ?? []), { id: set.organizationId, name: set.organizationName ?? set.organizationId, teams: [] }] : (set.organizations ?? []);
  const current = set.organizationId ? `organization:${set.organizationId}` : set.teamId ? `team:${set.teamId}` : "";
  const targetTeam = target?.startsWith("team:") ? options.find((team) => `team:${team.id}` === target) : undefined;
  const targetOrganization = target?.startsWith("organization:") ? organizations.find((one) => `organization:${one.id}` === target) : undefined;

  async function move() {
    setPending(true);
    setError(null);
    try {
      await onMoved(await apiClient.updateSetlist(set.id, targetOrganization ? { organizationId: targetOrganization.id } : { teamId: targetTeam?.id ?? null }));
      setTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="set-owner">{t("sets.ownerLabel")}</Label>
      <NativeSelect id="set-owner" value={current} onChange={(event) => setTarget(event.target.value)} className="w-full">
        <option value="">{t("sets.ownerPersonal")}</option>
        {options.map((team) => (
          <option key={team.id} value={`team:${team.id}`}>
            {team.name}
          </option>
        ))}
        {organizations.map((organization) => (
          <option key={organization.id} value={`organization:${organization.id}`}>
            {t("sets.ownerOrganizationOption", { name: organization.name })}
          </option>
        ))}
      </NativeSelect>
      <Dialog open={target !== null} onOpenChange={(open) => !pending && !open && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sets.ownerChangeTitle")}</DialogTitle>
            <DialogDescription>
              {targetOrganization
                ? t("sets.ownerToOrganization", { organization: targetOrganization.name })
                : targetTeam
                  ? t("sets.ownerToTeam", { team: targetTeam.name })
                  : t("sets.ownerToPersonal")}
            </DialogDescription>
          </DialogHeader>
          {targetTeam && !set.teamId && !set.organizationId ? <p className="text-sm text-muted-foreground">{t("sets.ownerToTeamShared")}</p> : null}
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)} disabled={pending}>
              {t("sets.cancel")}
            </Button>
            <Button onClick={() => void move()} disabled={pending}>
              {pending ? t("sets.moving") : t("sets.move")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** An organisation's set (issue #1037): the teams of it that change it, for who manages its sets. */
function EditorTeamsField({ set, onSaved }: { set: SetlistDetail; onSaved: (set: SetlistDetail) => Promise<void> }) {
  const { t } = useTranslation();
  const organization = set.organizations?.find((one) => one.id === set.organizationId);
  const saved = (set.editorTeams ?? []).map((team) => team.id);
  const [chosen, setChosen] = useState<string[]>(saved);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const savedKey = saved.join(",");
  useEffect(() => setChosen(savedKey ? savedKey.split(",") : []), [savedKey]);
  if (!organization) return null;
  const dirty = [...chosen].sort().join(",") !== [...saved].sort().join(",");

  async function save() {
    setPending(true);
    setMessage(null);
    try {
      await onSaved(await apiClient.updateSetlist(set.id, { editorTeamIds: chosen }));
      setMessage({ kind: "ok", text: t("sets.editorTeamsSaved") });
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setPending(false);
    }
  }

  return (
    <fieldset className="flex flex-col gap-1.5" data-testid="set-editor-teams">
      <legend className="text-sm font-medium">{t("sets.editorTeamsLabel")}</legend>
      <p className="text-xs text-muted-foreground">{t("sets.editorTeamsHint", { organization: organization.name })}</p>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {organization.teams.map((team) => (
          <label key={team.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={chosen.includes(team.id)} onChange={(event) => setChosen((now) => (event.target.checked ? [...now, team.id] : now.filter((id) => id !== team.id)))} />
            {team.name}
          </label>
        ))}
      </div>
      {message ? <p className={message.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{message.text}</p> : null}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => void save()} disabled={pending || !dirty}>
          {t("sets.editorTeamsSave")}
        </Button>
      </div>
    </fieldset>
  );
}

function DetailsCard({
  set,
  teams,
  onSaved,
}: {
  set: SetlistDetail;
  teams: TeamSummary[];
  onSaved: (set: SetlistDetail) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const navigate = useNavigate();
  const [name, setName] = useState(set.name ?? "");
  const [eventDate, setEventDate] = useState(set.eventDate ?? "");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    setName(set.name ?? "");
    setEventDate(set.eventDate ?? "");
  }, [set.id, set.name, set.eventDate]);

  const dirty = name.trim() !== (set.name ?? "") || eventDate !== (set.eventDate ?? "");

  async function save() {
    setPending(true);
    setMessage(null);
    try {
      await onSaved(await apiClient.updateSetlist(set.id, { name: name.trim() || null, eventDate: eventDate || null }));
      setMessage({ kind: "ok", text: t("sets.saved") });
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setPending(true);
    try {
      await apiClient.deleteSetlist(set.id);
      await router.invalidate();
      await navigate({ to: "/sets" });
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : String(err) });
      setPending(false);
      setConfirmingDelete(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("sets.details")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="set-date">{t("sets.dateLabel")}</Label>
              {/* A date's set takes its date from that date (issue #576): it moves on the calendar. */}
              <DatePicker id="set-date" value={eventDate} clearable={!set.fromEvent} disabled={!!set.fromEvent} onChange={setEventDate} testId="set-date" />
              {set.fromEvent ? <p className="text-xs text-muted-foreground">{t("sets.dateFromEvent")}</p> : null}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="set-name">{t("sets.nameLabel")}</Label>
              <Input
                id="set-name"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                placeholder={eventDate ? formatSetDate(eventDate, i18n.language, "long") : t("sets.untitled")}
              />
            </div>
          </div>
          {/* The date's host or music leader edits the set, but doesn't give it away or delete it (issue #520). */}
          {set.canManage !== false ? <OwnerField set={set} teams={teams} onMoved={onSaved} /> : null}
          {set.canManage !== false && set.organizationId ? <EditorTeamsField set={set} onSaved={onSaved} /> : null}
          {message ? (
            <p className={message.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{message.text}</p>
          ) : null}
          <div className="flex items-center justify-between">
            <Button type="submit" disabled={pending || !dirty}>
              {pending ? t("sets.saving") : t("sets.save")}
            </Button>
            {set.canManage !== false ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmingDelete(true)}>
                {t("sets.deleteSet")}
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>

      <Dialog open={confirmingDelete} onOpenChange={(open) => !pending && setConfirmingDelete(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("sets.confirmDelete")}</DialogTitle>
            <DialogDescription>{t("sets.confirmDeleteDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmingDelete(false)} disabled={pending}>
              {t("sets.cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void remove()} disabled={pending}>
              {pending ? t("sets.deleting") : t("sets.deleteSet")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** How fresh a set is (issue #1077): its songs never sung, and those not sung in 6 months; nothing when there are none. */
function SungSummary({ items }: { items: SetlistItem[] }) {
  const { t } = useTranslation();
  const fresh = items.filter((item) => item.sung?.isNew).length;
  const notLately = items.filter((item) => item.sung?.last && item.sung.last6Months === 0).length;
  const said = [fresh ? t("sung.set.new", { count: fresh }) : null, notLately ? t("sung.set.notLately", { count: notLately }) : null].filter(Boolean);
  return said.length ? <CardDescription data-testid="set-sung-summary">{said.join(" · ")}</CardDescription> : null;
}
