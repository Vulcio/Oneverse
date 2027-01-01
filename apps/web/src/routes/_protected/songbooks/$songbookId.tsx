import { ApiError, BULK_UPLOAD_EXTENSIONS, isNetworkError, isWorkingFile, isWorkingFolder, keptSongbook, onlineOrKept, sectionRange, type BulkUploadContentType, type BulkUploadFileMatch, type LanguageCode, type SongbookSection } from "@oneverse/core";
import { cn } from "@oneverse/ui/lib/utils";
import { droppedFiles } from "@oneverse/ui/lib/dropped-files";
import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronDown, Settings2, Share2, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";
import { openPacks, PACK_EXTENSIONS } from "#/lib/song-pack";
import { SongPicker } from "#/components/song-picker";
import { LanguageSelect } from "#/components/language-select";
import { AppearanceCard } from "@oneverse/planning/components/appearance-card";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Badge } from "@oneverse/ui/components/badge";
import { SongbookShareDialog } from "#/components/songbook-share-dialog";
import { TeamAccessDialog } from "@oneverse/app/components/team-access";
import { OrganizationAccessDialog } from "#/components/set-team-access";
import { OfflinePinButton } from "#/components/offline-pin-button";
import { SectionsEditor } from "#/components/sections-editor";
import { SongbookSheetChartsCard } from "#/components/sheet-charts";
import { SongbookSheetsCard } from "#/components/sheet-report";
import { useSheetMusicOpen } from "#/lib/sheet-view";
import { SongbookSongInfoCard } from "#/components/songbook-song-info";
import { deviceStorage } from "#/lib/offline-data";
import { FieldError } from "@oneverse/ui/components/field";
import { SongbookSongs, type SongbookRow } from "./-songbook-songs";

/** A bulk upload's files go in batches of at most this many files and bytes (issue #202): within the API's limit per request, and its memory. */
const BULK_UPLOAD_BATCH_FILES = 100;
const BULK_UPLOAD_BATCH_BYTES = 50 * 1024 * 1024;

export const Route = createFileRoute("/_protected/songbooks/$songbookId")({
  // Offline, the copy kept with "Keep a local copy" (issue #52), read-only.
  loader: async ({ context, params }) => {
    // Its songs as the Library lists them (issue #440), asked alongside; offline, or from an older API, the entries alone.
    const songsLoading = context.offline ? Promise.resolve(null) : apiClient.getSongbookSongs(params.songbookId).then((found) => found.songs, () => null);
    const songbook = await onlineOrKept(
      () =>
        apiClient.getSongbook(params.songbookId).catch((error: unknown) => {
          if (isNetworkError(error)) throw error;
          return null;
        }),
      () => keptSongbook(deviceStorage(), params.songbookId),
    );
    if (!songbook) throw redirect({ to: "/songbooks" });
    const songs = await songsLoading;
    return { session: context.session, teams: context.teams, songbook, songs, offline: !!context.offline };
  },
  component: SongbookDetail,
});

function SongbookDetail() {
  const { t } = useTranslation();
  const router = useRouter();
  const navigate = useNavigate();
  const { session, teams, songbook, songs, offline } = Route.useLoaderData();

  // Its owner (or its team's admins) change, share and delete it; someone it's shared with to edit changes its entries and details (issue #211).
  const owns =
    songbook.access === "own" ||
    (!songbook.access &&
      (session.isGlobalAdmin ||
        (songbook.ownerScope === "USER"
          ? songbook.ownerUserId === session.userId
          : songbook.ownerScope === "TEAM"
            ? teams.some((team) => team.id === songbook.ownerTeamId && team.currentUserRole === "ADMIN")
            : false)));
  const canEdit = !offline && (owns || songbook.access === "edit");
  const sharedWithMe = songbook.access === "edit" || (songbook.access === "view" && songbook.ownerScope !== "GLOBAL");
  const [sharing, setSharing] = useState(false);
  const [leaving, setLeaving] = useState(false);

  async function leave() {
    setLeaving(true);
    try {
      await apiClient.leaveSharedSongbook(songbook.id);
      await router.invalidate();
      await navigate({ to: "/songbooks" });
    } finally {
      setLeaving(false);
    }
  }
  const sheetMusicOpen = useSheetMusicOpen();
  const isNumbered = songbook.kind === "NUMBERED";

  const [name, setName] = useState(songbook.name);
  const [abbreviation, setAbbreviation] = useState(songbook.abbreviation ?? "");
  const [language, setLanguage] = useState(songbook.language ?? "");
  const [publisher, setPublisher] = useState(songbook.publisher ?? "");
  const [year, setYear] = useState(songbook.year?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState(false);

  const [entryFilter, setEntryFilter] = useState("");
  const [selectedSongVersionId, setSelectedSongVersionId] = useState("");
  const [entryCode, setEntryCode] = useState("");
  const [addingEntry, setAddingEntry] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);
  // One's own song into a team's songbook: shared with the team or moved to it first (issue #340).
  const [askingTeam, setAskingTeam] = useState<{ title: string; team: string } | null>(null);
  // One's own song into an organisation's songbook (issue #620): listed there, or given to it.
  const [askingOrganization, setAskingOrganization] = useState<string | null>(null);
  const [pickedSection, setSectionFilter] = useState("");

  // Read as loaded, never a copy: a page come back to is drawn from what it had, then loaded again (issue #1066).
  const sections = songbook.sections ?? [];
  // One renamed or removed since isn't looked for any more.
  const sectionFilter = sections.some((section) => section.label === pickedSection) ? pickedSection : "";
  const [detailsOpen, setDetailsOpen] = useState(false);

  const [materializingId, setMaterializingId] = useState<string | null>(null);
  const [materializeError, setMaterializeError] = useState<string | null>(null);

  const [bulkUploadType, setBulkUploadType] = useState<BulkUploadContentType>("CHORDPRO");
  const [bulkUploadFiles, setBulkUploadFiles] = useState<File[]>([]);
  const [bulkUploadPreview, setBulkUploadPreview] = useState<BulkUploadFileMatch[] | null>(null);
  const [previewingBulkUpload, setPreviewingBulkUpload] = useState(false);
  const [committingBulkUpload, setCommittingBulkUpload] = useState(false);
  const [bulkUploadResult, setBulkUploadResult] = useState<{ queued: number; skipped: string[] } | null>(null);
  const [bulkUploadError, setBulkUploadError] = useState<string | null>(null);
  const [bulkUploadProgress, setBulkUploadProgress] = useState<{ done: number; of: number } | null>(null);
  const [bulkUploadDragOver, setBulkUploadDragOver] = useState(false);

  // Songs already in the book aren't offered again.
  const alreadyAdded = useMemo(() => new Set(songbook.entries.map((entry) => entry.songVersionId)), [songbook.entries]);

  const visibleRows = useMemo<SongbookRow[]>(() => {
    const byId = new Map((songs ?? []).map((song) => [song.id, song]));
    const entries = sectionFilter ? songbook.entries.filter((entry) => entry.sectionLabel === sectionFilter) : songbook.entries;
    return entries.map((entry) => ({ entry, song: byId.get(entry.songVersionId) ?? null }));
  }, [songbook.entries, songs, sectionFilter]);

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      await apiClient.updateSongbook(songbook.id, {
        name,
        abbreviation: abbreviation.trim() || undefined,
        language: (language.trim() || undefined) as LanguageCode | undefined,
        publisher: publisher.trim() || undefined,
        year: year.trim() ? Number(year) : undefined,
      });
      await router.invalidate();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      await apiClient.deleteSongbook(songbook.id);
      await navigate({ to: "/songbooks" });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  async function addEntry(teamAccess?: "share" | "move", organizationAccess?: "list" | "give") {
    if (!selectedSongVersionId || (isNumbered && !entryCode.trim())) return;
    setAddingEntry(true);
    setEntryError(null);
    try {
      await apiClient.addSongbookEntry(songbook.id, selectedSongVersionId, isNumbered ? entryCode.trim() : undefined, teamAccess, organizationAccess);
      setAskingTeam(null);
      setAskingOrganization(null);
      setSelectedSongVersionId("");
      setEntryCode("");
      setEntryFilter("");
      await router.invalidate();
    } catch (err) {
      if (err instanceof ApiError && err.code === "SONG_NOT_SHARED") {
        // Picking a song writes its title in the search box.
        setAskingTeam({ title: entryFilter, team: teams.find((team) => team.id === songbook.ownerTeamId)?.name ?? "" });
        return;
      }
      if (err instanceof ApiError && err.code === "SONG_NOT_IN_ORGANIZATION") {
        setAskingOrganization(entryFilter);
        return;
      }
      setEntryError(err instanceof Error ? err.message : String(err));
    } finally {
      setAddingEntry(false);
    }
  }

  async function removeEntry(entryId: string) {
    try {
      await apiClient.removeSongbookEntry(songbook.id, entryId);
      await router.invalidate();
    } catch (err) {
      setEntryError(err instanceof Error ? err.message : String(err));
    }
  }

  async function materializeEntry(catalogEntryId: string) {
    setMaterializingId(catalogEntryId);
    setMaterializeError(null);
    try {
      await apiClient.materializeSongbookCatalogEntry(songbook.id, catalogEntryId);
      await router.invalidate();
    } catch (err) {
      setMaterializeError(err instanceof Error ? err.message : String(err));
    } finally {
      setMaterializingId(null);
    }
  }

  async function selectBulkUploadFiles(chosen: File[], type = bulkUploadType) {
    // A .zip, a Word document or one text file of many songs, opened into one file per song (issue #1031).
    const files = await openPacks(chosen.filter((file) => !isWorkingFile(file.webkitRelativePath))).catch(() => chosen);
    setBulkUploadFiles(files);
    setBulkUploadResult(null);
    setBulkUploadError(null);
    setBulkUploadPreview(null);
    if (files.length === 0) return;
    setPreviewingBulkUpload(true);
    try {
      const matches = await apiClient.previewBulkUpload(
        songbook.id,
        files.map((file) => file.name),
        type,
      );
      setBulkUploadPreview(matches);
    } catch (err) {
      setBulkUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewingBulkUpload(false);
    }
  }

  async function commitBulkUpload() {
    if (!bulkUploadPreview) return;
    const matchedFilenames = new Set(
      bulkUploadPreview.filter((match) => match.status === "MATCHED").map((match) => match.filename),
    );
    const filesToUpload = bulkUploadFiles.filter((file) => matchedFilenames.has(file.name));
    // A sheet's report (issue #1057) goes in the same request as its sheet.
    const byName = new Map(bulkUploadFiles.map((file) => [file.name, file]));
    const reports = new Map(
      bulkUploadPreview.flatMap((match) => {
        const report = match.reportFor && byName.get(match.filename);
        return report ? [[match.reportFor!, report] as const] : [];
      }),
    );
    const withReport = (file: File) => [file, ...(reports.has(file.name) ? [reports.get(file.name)!] : [])];
    if (filesToUpload.length === 0) return;

    setCommittingBulkUpload(true);
    setBulkUploadError(null);
    // In batches (issue #202): the API takes so many files, and so many MB, per request.
    const batches: File[][] = [];
    for (const file of filesToUpload) {
      const last = batches.at(-1);
      if (!last || last.length >= BULK_UPLOAD_BATCH_FILES || last.reduce((total, one) => total + one.size, 0) + file.size > BULK_UPLOAD_BATCH_BYTES) batches.push([file]);
      else last.push(file);
    }
    const total = { queued: 0, skipped: [] as string[] };
    setBulkUploadProgress({ done: 0, of: filesToUpload.length });
    try {
      for (const batch of batches) {
        const result = await apiClient.commitBulkUpload(songbook.id, bulkUploadType, batch.flatMap(withReport));
        total.queued += result.queued;
        total.skipped.push(...result.skipped);
        setBulkUploadProgress((progress) => progress && { ...progress, done: progress.done + batch.length });
      }
      setBulkUploadResult(total);
      setBulkUploadFiles([]);
      setBulkUploadPreview(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // What was already sent stays queued: said, so it isn't sent twice.
      setBulkUploadError(total.queued ? t("songbooks.bulkUploadPartly", { queued: total.queued, message }) : message);
      if (total.queued) setBulkUploadResult(total);
    } finally {
      setCommittingBulkUpload(false);
      setBulkUploadProgress(null);
    }
  }

  async function saveSections(next: SongbookSection[]) {
    await apiClient.updateSongbook(songbook.id, { sections: next });
    await router.invalidate();
  }

  return (
    <div className="flex flex-col gap-6">
      {owns ? (
        <SongbookShareDialog
          songbookId={songbook.id}
          songbookName={songbook.name}
          personal={songbook.ownerScope === "USER"}
          ownerTeamId={songbook.ownerScope === "TEAM" ? songbook.ownerTeamId : null}
          organization={songbook.organization ?? null}
          editorTeams={songbook.editorTeams ?? []}
          open={sharing}
          onOpenChange={setSharing}
          onGiven={() => void router.invalidate()}
        />
      ) : null}
      <TeamAccessDialog
        testId="songbook-team-access"
        song={askingTeam?.title ?? null}
        team={askingTeam?.team ?? ""}
        description={t("songbooks.teamAccessDescription", { team: askingTeam?.team ?? "" })}
        busy={addingEntry}
        error={askingTeam ? entryError : null}
        onChoose={(access) => void addEntry(access)}
        onCancel={() => setAskingTeam(null)}
      />
      <OrganizationAccessDialog
        song={askingOrganization}
        organization={songbook.organization?.name ?? ""}
        busy={addingEntry}
        error={askingOrganization !== null ? entryError : null}
        onChoose={(access) => void addEntry(undefined, access)}
        onCancel={() => setAskingOrganization(null)}
      />
      <div>
        <div className="flex min-w-0 items-center gap-3">
          <EntityAvatar name={songbook.name} color={songbook.color} avatarUrl={songbook.avatarUrl} size={40} />
          <h1 className="min-w-0 text-2xl font-semibold break-words">{songbook.name}</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          {[
            songbook.ownerScope === "GLOBAL"
              ? t("songbooks.global")
              : songbook.ownerScope === "TEAM"
                ? t("songbooks.teamOwned")
                : songbook.ownerScope === "ORGANIZATION"
                  ? t("songbooks.organizationOwner", { name: songbook.organization?.name ?? "" })
                  : t("songbooks.personal"),
            // The teams that edit an organisation's songbook (issue #620).
            songbook.editorTeams?.length ? t("songbooks.editedBy", { teams: songbook.editorTeams.map((team) => team.name).join(", ") }) : null,
            // Limited to some teams (issue #665); its organisation's admins change it on the organisation's page.
            songbook.ownerScope === "ORGANIZATION" && songbook.readers === "TEAMS" ? t("songbooks.readByTeams") : null,
            isNumbered ? t("songbooks.kindNumbered") : t("songbooks.kindSimple"),
            t("songbooks.entriesCount", { count: songbook.entries.length }),
            songbook.publisher,
            songbook.year,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <OfflinePinButton kind="SONGBOOK" targetId={songbook.id} />
          {/* Shared with people and teams (issue #211), by its owner. */}
          {owns && !offline && songbook.ownerScope !== "GLOBAL" ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setSharing(true)} data-testid="songbook-share">
              <Share2 />
              {t("songbookSharing.share")}
            </Button>
          ) : null}
          {sharedWithMe ? (
            <Badge variant="muted" data-testid="songbook-shared-with-me" data-access={songbook.access}>
              <Users className="size-3" />
              {songbook.access === "edit" ? t("songbookSharing.sharedToEdit") : t("songbookSharing.sharedToView")}
            </Badge>
          ) : null}
          {/* Shared with them (not through a team): theirs to take out of their songbooks (issue #211). */}
          {songbook.sharedWithMe && !offline ? (
            <Button type="button" variant="ghost" size="sm" disabled={leaving} onClick={() => void leave()} data-testid="songbook-leave">
              {t("songbookSharing.leave")}
            </Button>
          ) : null}
          {/* Its details, sections and deletion, tucked away: the page is about its entries (issue #148). */}
          <Button type="button" variant="outline" size="sm" aria-expanded={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)} data-testid="songbook-details-toggle">
            <Settings2 />
            {t("songbooks.details")}
            <ChevronDown className={detailsOpen ? "rotate-180 transition-transform" : "transition-transform"} />
          </Button>
        </div>
      </div>

      {detailsOpen ? (
        <div className="flex flex-col gap-6" data-testid="songbook-details">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("songbooks.details")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-name">{t("songbooks.name")}</Label>
                <Input id="songbook-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-abbreviation">{t("songbooks.abbreviation")}</Label>
                <Input
                  id="songbook-abbreviation"
                  value={abbreviation}
                  onChange={(e) => setAbbreviation(e.target.value)}
                  disabled={!canEdit}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-language">{t("songbooks.language")}</Label>
                <LanguageSelect
                  id="songbook-language"
                  value={language}
                  onChange={setLanguage}
                  disabled={!canEdit}
                  allowEmpty
                  emptyLabel={t("common.noLanguage")}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-publisher">{t("songbooks.publisher")}</Label>
                <Input
                  id="songbook-publisher"
                  value={publisher}
                  onChange={(e) => setPublisher(e.target.value)}
                  disabled={!canEdit}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-year">{t("songbooks.year")}</Label>
                <Input
                  id="songbook-year"
                  type="number"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  disabled={!canEdit}
                />
              </div>
              {saveError ? <FieldError>{saveError}</FieldError> : null}
              {canEdit ? (
                <div className="flex items-center justify-between">
                  <Button onClick={() => void save()} disabled={saving || !name.trim()}>
                    {saving ? t("songbooks.saving") : t("songbooks.save")}
                  </Button>
                  {owns ? <ConfirmButton
                    label={t("songbooks.deleteSongbook")}
                    confirmLabel={t("songbooks.confirmDelete")}
                    busyLabel={t("songbooks.deleting")}
                    cancelLabel={t("songbooks.cancel")}
                    busy={deleting}
                    onConfirm={remove}
                  /> : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
          {/* Its colour and picture (issue #161). */}
          {canEdit ? (
            <AppearanceCard api={apiClient}
              owner="songbooks"
              id={songbook.id}
              name={songbook.name}
              color={songbook.color}
              avatarUrl={songbook.avatarUrl}
              onColor={(color) => apiClient.updateSongbook(songbook.id, { color })}
              onChanged={() => router.invalidate()}
            />
          ) : null}
          {isNumbered ? (
            <SectionsEditor
              sections={sections}
              canEdit={canEdit}
              description={songbook.followsCatalogSections ? t("songbooks.followsCatalogSections") : undefined}
              onUploadImage={async (file) => (await apiClient.uploadSectionImage("songbooks", songbook.id, file, file.name)).image}
              onSave={saveSections}
            >
              {canEdit && songbook.catalogSections?.length ? (
                // The catalogue's printed volumes differ: offered, as this songbook has its own (issue #55).
                <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted px-3 py-2 text-sm">
                  <span className="text-muted-foreground">
                    {t("songbooks.catalogSections", { sections: songbook.catalogSections.map((section) => `${section.label} (${sectionRange(section)})`).join(", ") })}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => void saveSections(songbook.catalogSections!)}>
                    {t("songbooks.useCatalogSections")}
                  </Button>
                </div>
              ) : null}
            </SectionsEditor>
          ) : null}
        </div>
      ) : null}

      {songbook.pendingEntries && songbook.pendingEntries.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">
              {t("songbooks.pendingEntries")} ({songbook.pendingEntries.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t("songbooks.pendingEntriesDescription")}</p>
            <ul className="flex max-h-96 flex-col divide-y overflow-auto">
              {songbook.pendingEntries.map((entry) => (
                <li
                  key={entry.catalogEntryId}
                  className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-14 shrink-0 rounded-md bg-muted px-2 py-1 text-center text-xs font-medium">
                      {entry.entryCode}
                    </span>
                    <span className="text-sm">{entry.title}</span>
                  </div>
                  {canEdit ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void materializeEntry(entry.catalogEntryId)}
                      disabled={materializingId === entry.catalogEntryId}
                    >
                      {materializingId === entry.catalogEntryId ? t("songbooks.starting") : t("songbooks.start")}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            {materializeError ? <FieldError>{materializeError}</FieldError> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("songbooks.entries")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {songbook.entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("songbooks.noEntriesYet")}</p>
          ) : (
            // Library-like columns, chosen on this device; a star, Add to set and "…" on each (issue #440).
            <SongbookSongs
              songbookId={songbook.id}
              rows={visibleRows}
              numbered={isNumbered}
              sections={isNumbered ? sections : []}
              canEdit={canEdit}
              onRemove={(entryId) => void removeEntry(entryId)}
              filter={
                isNumbered && sections.length > 0 ? (
                  <NativeSelect value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)} compact>
                    <option value="">{t("songbooks.allSections")}</option>
                    {sections.map((section) => (
                      <option key={section.label} value={section.label}>
                        {section.label}
                      </option>
                    ))}
                  </NativeSelect>
                ) : undefined
              }
            />
          )}

          {canEdit ? (
            <div className="flex flex-col gap-2 border-t pt-4">
              <Label htmlFor="entry-search">{t("songbooks.addEntry")}</Label>
              <div className="flex flex-wrap gap-2">
                {/* Found as the search box finds songs (issue #424): by title, artist, CCLI or a number in another songbook. */}
                <SongPicker
                  id="entry-search"
                  className="w-full max-w-xs"
                  query={entryFilter}
                  onQueryChange={(value) => {
                    setEntryFilter(value);
                    setSelectedSongVersionId("");
                  }}
                  closed={!!selectedSongVersionId}
                  exclude={alreadyAdded}
                  placeholder={t("songbooks.searchSongPlaceholder")}
                  empty={t("songbooks.noMatchingSongs")}
                  onPick={(song) => {
                    setSelectedSongVersionId(song.id);
                    setEntryFilter(song.label);
                  }}
                  testIds={{ item: "songbook-add-song" }}
                />
                {isNumbered ? (
                  <Input
                    value={entryCode}
                    onChange={(e) => setEntryCode(e.target.value)}
                    placeholder={t("songbooks.entryCodePlaceholder")}
                    className="w-28"
                  />
                ) : null}
                <Button
                  onClick={() => void addEntry()}
                  disabled={addingEntry || !selectedSongVersionId || (isNumbered && !entryCode.trim())}
                >
                  {addingEntry ? t("songbooks.adding") : t("songbooks.add")}
                </Button>
              </div>
              {entryError ? <FieldError>{entryError}</FieldError> : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Its songs' details, edited in place and brought up to date in one pass (issue #353). */}
      {canEdit ? <SongbookSongInfoCard songbookId={songbook.id} /> : null}

      {/* The sheets a converter made, and those to check (issue #1057). */}
      {canEdit && sheetMusicOpen ? <SongbookSheetsCard songbookId={songbook.id} /> : null}
      {/* And its songs' charts from them (issue #1099). */}
      {canEdit && sheetMusicOpen ? <SongbookSheetChartsCard songbookId={songbook.id} /> : null}

      {/* A bulk upload writes into its owner's songs: the owner's (issue #211). */}
      {isNumbered && canEdit && owns ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("songbooks.bulkUpload")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t("songbooks.bulkUploadDescription")}</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bulk-upload-type">{t("songbooks.bulkUploadType")}</Label>
                <NativeSelect
                  id="bulk-upload-type"
                  value={bulkUploadType}
                  onChange={(e) => {
                    const type = e.target.value as BulkUploadContentType;
                    setBulkUploadType(type);
                    // Files already chosen: matched again for this kind (issue #201).
                    if (bulkUploadFiles.length) void selectBulkUploadFiles(bulkUploadFiles, type);
                  }}
                >
                  <option value="CHORDPRO">{t("songbooks.bulkUploadTypeChordpro")}</option>
                  <option value="PDF">{t("songbooks.bulkUploadTypePdf")}</option>
                  {sheetMusicOpen ? <option value="MUSICXML">{t("songbooks.bulkUploadTypeMusicxml")}</option> : null}
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bulk-upload-files">{t("songbooks.bulkUploadChooseFiles")}</Label>
                <input
                  id="bulk-upload-files"
                  type="file"
                  multiple
                  // The chosen kind's files, in the picker (issue #201).
                  accept={[...BULK_UPLOAD_EXTENSIONS[bulkUploadType], ...(bulkUploadType === "MUSICXML" ? [".json"] : []), ...PACK_EXTENSIONS].join(",")}
                  disabled={previewingBulkUpload || committingBulkUpload}
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    void selectBulkUploadFiles(files);
                  }}
                  className="w-full min-w-0 text-sm"
                />
              </div>
              {/* A whole folder at once (issue #40): every file in it, its folders' too; the preview leaves out the other kinds. */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bulk-upload-folder">{t("songbooks.bulkUploadChooseFolder")}</Label>
                <input
                  id="bulk-upload-folder"
                  type="file"
                  {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                  disabled={previewingBulkUpload || committingBulkUpload}
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    void selectBulkUploadFiles(files);
                  }}
                  className="w-full min-w-0 text-sm"
                />
              </div>
            </div>
            <div
              className={cn(
                "rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground transition-colors",
                bulkUploadDragOver && "border-primary bg-primary/5 text-foreground",
              )}
              data-testid="bulk-upload-drop"
              onDragOver={(e) => {
                e.preventDefault();
                setBulkUploadDragOver(true);
              }}
              onDragLeave={() => setBulkUploadDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setBulkUploadDragOver(false);
                if (previewingBulkUpload || committingBulkUpload) return;
                void droppedFiles(e.dataTransfer, isWorkingFolder).then((files) => {
                  if (files.length) void selectBulkUploadFiles(files);
                });
              }}
            >
              {t("songbooks.bulkUploadDrop")}
            </div>

            {previewingBulkUpload ? (
              <p className="text-sm text-muted-foreground">{t("songbooks.bulkUploadPreviewing")}</p>
            ) : null}

            {bulkUploadPreview && bulkUploadPreview.length > 0 ? (
              <div className="flex flex-col gap-2 border-t pt-4">
                {/* System files ("._jem001.chordpro", ".DS_Store"): left out, only counted (issue #201). */}
                {bulkUploadPreview.some((match) => match.ignoredBecause === "hidden") ? (
                  <p className="text-xs text-muted-foreground" data-testid="bulk-upload-hidden">
                    {t("songbooks.bulkUploadHiddenLeftOut", { count: bulkUploadPreview.filter((match) => match.ignoredBecause === "hidden").length })}
                  </p>
                ) : null}
                {/* The converter's reports (issue #1057): each goes with its sheet, only counted here. */}
                {bulkUploadPreview.some((match) => match.status === "REPORT") ? (
                  <p className="text-xs text-muted-foreground" data-testid="bulk-upload-reports">
                    {t("songbooks.bulkUploadReports", { count: bulkUploadPreview.filter((match) => match.status === "REPORT").length })}
                  </p>
                ) : null}
                <ul className="flex max-h-64 flex-col divide-y overflow-auto">
                  {bulkUploadPreview.filter((match) => match.ignoredBecause !== "hidden" && match.status !== "REPORT").map((match, index) => (
                    <li key={`${match.filename}-${index}`} className="flex items-center justify-between gap-4 py-2 text-sm" data-testid="bulk-upload-row" data-status={match.status}>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{match.filename}</span>
                        {/* Which file it clashes with. */}
                        {match.conflictsWith?.length ? (
                          <span className="truncate text-xs text-muted-foreground" data-testid="bulk-upload-conflicts-with">
                            {t("songbooks.bulkUploadConflictsWith", { files: match.conflictsWith.join(", ") })}
                          </span>
                        ) : null}
                      </span>
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        {match.entryCode ? (
                          <span className="rounded-md bg-muted px-2 py-1 text-center text-xs font-medium">
                            {match.entryCode}
                          </span>
                        ) : null}
                        <span
                          className={
                            match.status === "MATCHED"
                              ? "text-xs font-medium text-primary"
                              : "text-xs font-medium text-destructive"
                          }
                        >
                          {match.status === "MATCHED"
                            ? t("songbooks.bulkUploadStatusMatched")
                            : match.status === "DUPLICATE"
                              ? t("songbooks.bulkUploadStatusDuplicate")
                              : match.status === "IGNORED"
                                ? t("songbooks.bulkUploadStatusWrongType")
                                : t("songbooks.bulkUploadStatusUnmatched")}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <Button
                  onClick={() => void commitBulkUpload()}
                  disabled={committingBulkUpload || !bulkUploadPreview.some((match) => match.status === "MATCHED")}
                  className="self-start"
                >
                  {committingBulkUpload ? (bulkUploadProgress && bulkUploadProgress.of > BULK_UPLOAD_BATCH_FILES ? t("songbooks.bulkUploadUploadingOf", { done: bulkUploadProgress.done, of: bulkUploadProgress.of }) : t("songbooks.bulkUploadUploading")) : t("songbooks.bulkUploadConfirm")}
                </Button>
              </div>
            ) : null}

            {bulkUploadResult ? (
              <div className="text-sm">
                <p>{t("songbooks.bulkUploadResult", { queued: bulkUploadResult.queued })}</p>
                {bulkUploadResult.skipped.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("songbooks.bulkUploadSkipped", { files: bulkUploadResult.skipped.join(", ") })}
                  </p>
                ) : null}
              </div>
            ) : null}

            {bulkUploadError ? <FieldError>{bulkUploadError}</FieldError> : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
