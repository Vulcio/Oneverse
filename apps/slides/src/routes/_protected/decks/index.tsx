import { ApiError, DECK_SIZES, deckFlyThrough, emptyDeckDocument, type DeckCanvasLayout, type DeckDocument, type DeckLight, type DeckSummary, type MyOrganizations, type TeamSummary } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Building2, FileUp, Plus, Presentation, Search, UserRound, UsersRound } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { Textarea } from "@oneverse/ui/components/textarea";
import { LayoutTiles, LightChoices } from "#/components/canvas-layout";
import { SlideSizeFields, usableSize } from "#/components/slide-size";
import { SlideThumb } from "#/components/slide-thumb";
import { browseRailItems, Rail } from "#/components/rail";
import { apiClient } from "#/lib/api-client";
import { cn } from "@oneverse/ui/lib/utils";

/** Which decks the page shows (issue #690): all of them, the last changed first, or those of one's teams and organisations; and whose. */
type DecksView = "all" | "recent" | "shared";

/** The decks one can open (issue #646): one's own, one's teams' and organisations'. */
export const Route = createFileRoute("/_protected/decks/")({
  validateSearch: (search: Record<string, unknown>): { view?: DecksView; owner?: string } => ({
    view: search.view === "recent" || search.view === "shared" ? search.view : undefined,
    owner: typeof search.owner === "string" && /^(mine|team:|organization:)/.test(search.owner) ? search.owner : undefined,
  }),
  component: DecksPage,
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Whose a deck is, as the panel's filters name it: mine, team:<id> or organization:<id>. */
const ownerKey = (deck: DeckSummary) => (deck.ownerScope === "TEAM" ? `team:${deck.ownerTeamId}` : deck.ownerScope === "ORGANIZATION" ? `organization:${deck.ownerOrganizationId}` : "mine");

function DecksPage() {
  const { t } = useTranslation();
  const { session } = Route.useRouteContext();
  const { view = "all", owner } = Route.useSearch();
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState<"blank" | "import" | null>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    apiClient
      .listDecks()
      .then(setDecks)
      .catch((err: unknown) => setError(message(err)));
  }, []);
  // Whose decks there are: one's own, then each team and organisation, with how many.
  const owners = useMemo(() => {
    const found = new Map<string, { key: string; name: string; count: number; scope: DeckSummary["ownerScope"] }>();
    for (const deck of decks ?? []) {
      const key = ownerKey(deck);
      const one = found.get(key) ?? { key, name: deck.ownerName ?? t("slidesApp.mine"), count: 0, scope: deck.ownerScope };
      one.count += 1;
      found.set(key, one);
    }
    return [...found.values()].sort((a, b) => (a.key === "mine" ? -1 : b.key === "mine" ? 1 : a.name.localeCompare(b.name)));
  }, [decks, t]);
  const shown = useMemo(() => {
    const words = query.trim().toLocaleLowerCase();
    const list = (decks ?? []).filter((deck) => (view !== "shared" || deck.ownerScope !== "USER") && (!owner || ownerKey(deck) === owner) && (!words || deck.name.toLocaleLowerCase().includes(words)));
    return view === "recent" ? [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : list;
  }, [decks, view, owner, query]);
  const title = owner ? (owners.find((one) => one.key === owner)?.name ?? t("slidesApp.decks")) : t(`slidesApp.browse.${view}`);
  return (
    <div className="flex h-dvh">
      <Rail session={session} items={browseRailItems(t, view, session)} />
      {/* Whose decks: all, one's own, each team's and organisation's. */}
      <aside className="app-tint bg-app-panel flex w-60 shrink-0 flex-col border-r max-md:hidden" data-testid="decks-panel">
        <div className="flex h-14 shrink-0 items-center border-b px-4">
          <h2 className="font-semibold">{t("slidesApp.decks")}</h2>
        </div>
        <nav className="flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2" aria-label={t("slidesApp.browse.whose")}>
          <OwnerLink to={{ view: view === "all" ? undefined : view }} active={!owner} icon={<Presentation />} label={t(`slidesApp.browse.${view}`)} count={decks?.filter((deck) => view !== "shared" || deck.ownerScope !== "USER").length} testId="decks-owner-all" />
          {owners
            .filter((one) => view !== "shared" || one.key !== "mine")
            .map((one) => (
              <OwnerLink key={one.key} to={{ view: view === "all" ? undefined : view, owner: one.key }} active={owner === one.key} icon={one.key === "mine" ? <UserRound /> : one.scope === "ORGANIZATION" ? <Building2 /> : <UsersRound />} label={one.name} count={one.count} testId={`decks-owner-${one.key === "mine" ? "mine" : one.key.replace(":", "-")}`} />
            ))}
        </nav>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <label className="relative flex max-w-sm flex-1 items-center">
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
            <span className="sr-only">{t("slidesApp.browse.search")}</span>
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("slidesApp.browse.search")} className="h-9 pl-8" data-testid="decks-search" />
          </label>
          <span className="flex-1" />
          <Button variant="outline" onClick={() => setMaking("import")} data-testid="import-file">
            <FileUp />
            <span className="max-sm:sr-only">{t("slidesApp.importFile")}</span>
          </Button>
          <Button onClick={() => setMaking("blank")} data-testid="new-deck">
            <Plus />
            <span className="max-sm:sr-only">{t("slidesApp.newDeck")}</span>
          </Button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-6 md:px-8">
          <h1 className="text-2xl font-semibold" data-testid="decks-title">
            {title}
          </h1>
          {error ? <FieldError>{error}</FieldError> : null}
          {decks === null && !error ? <Spinner label={t("common.loading")} /> : null}
          {decks && shown.length === 0 ? <p className="text-muted-foreground">{decks.length === 0 ? t("slidesApp.empty") : t("slidesApp.browse.none")}</p> : null}
          {shown.length > 0 ? (
            <ul className="grid grid-cols-1 gap-x-5 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" data-testid="deck-list">
              {shown.map((deck) => (
                <li key={deck.id}>
                  <Link to="/decks/$deckId" params={{ deckId: deck.id }} className="group flex flex-col gap-2" data-testid="deck-card">
                    <SlideThumb size={deck.size} slide={deck.firstSlide} files={deck.firstSlideFiles} brand={deck.brand} className="transition-colors group-hover:border-primary" />
                    <span className="flex flex-col">
                      <span className="truncate font-medium">{deck.name}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {[deck.ownerName ?? t("slidesApp.mine"), t("slidesApp.slides", { count: deck.slides }), t("slidesApp.browse.edited", { when: new Date(deck.updatedAt).toLocaleDateString() })].join(" · ")}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </main>
      <NewDeckDialog making={making} onClose={() => setMaking(null)} />
    </div>
  );
}

function OwnerLink({ to, active, icon, label, count, testId }: { to: { view?: DecksView; owner?: string }; active: boolean; icon: ReactNode; label: string; count?: number; testId: string }) {
  return (
    <Link to="/decks" search={to} className={cn("flex items-center gap-2 rounded-md px-2.5 py-2 text-sm hover:bg-sidebar-accent [&>svg]:size-4 [&>svg]:text-muted-foreground", active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground")} aria-current={active ? "page" : undefined} data-testid={testId}>
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {count ? <span className="text-xs text-muted-foreground tabular-nums">{count}</span> : null}
    </Link>
  );
}

/** A new deck: empty, or a PDF's pages as its slides; whose it is when one runs a team or an organisation. */
function NewDeckDialog({ making, onClose }: { making: "blank" | "import" | null; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [size, setSize] = useState<DeckDocument["size"]>({ ...DECK_SIZES.wide });
  // A fly-through (issue #859): how its topics are laid out, their names one a line, its light.
  const [layout, setLayout] = useState<DeckCanvasLayout | null>(null);
  const [topics, setTopics] = useState("");
  const [light, setLight] = useState<DeckLight>("dusk");
  const named = topics.split("\n").filter((one) => one.trim());
  const [owners, setOwners] = useState<{ teams: TeamSummary[]; organizations: MyOrganizations["organizations"] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!making || owners) return;
    Promise.all([apiClient.listTeams(), apiClient.listMyOrganizations()])
      .then(([teams, mine]) => setOwners({ teams: teams.filter((team) => team.currentUserRole === "ADMIN"), organizations: mine.organizations.filter((one) => one.currentUserRole === "ADMIN") }))
      .catch(() => setOwners({ teams: [], organizations: [] }));
  }, [making, owners]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (making === "import" && !file) return;
    setBusy(true);
    setError(null);
    try {
      const [scope, id] = owner.split(":");
      const deck = await apiClient.createDeck({
        name: name.trim() || file?.name.replace(/\.(oneverse|zip|pdf|pptx|ppsx|potx|ppt|pps|pot|odp|otp|html?)$/i, "") || t("slidesApp.untitled"),
        ...(scope === "team" ? { teamId: id } : scope === "organization" ? { organizationId: id } : {}),
        // Its slide size (issue #680); an imported file brings its own.
        ...(making === "blank" ? { document: layout ? deckFlyThrough({ size, layout, topics: named, light }) : emptyDeckDocument(size) } : {}),
      });
      if (file) await apiClient.importIntoDeck(deck.id, file, file.name);
      await navigate({ to: "/decks/$deckId", params: { deckId: deck.id } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : message(err));
      setBusy(false);
    }
  };
  const choices = owners ? [...owners.teams.map((team) => ({ value: `team:${team.id}`, label: team.name })), ...owners.organizations.map((one) => ({ value: `organization:${one.id}`, label: one.name }))] : [];
  return (
    <Dialog open={making !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{making === "import" ? t("slidesApp.importFile") : t("slidesApp.newDeckTitle")}</DialogTitle>
            {making === "import" ? <DialogDescription>{t("slidesApp.importFileHint")}</DialogDescription> : null}
          </DialogHeader>
          {making === "import" ? (
            <Field>
              <input ref={input} type="file" accept=".oneverse,.zip,application/pdf,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,.pptx,.ppsx,.potx,application/vnd.ms-powerpoint,.ppt,.pps,.pot,application/vnd.oasis.opendocument.presentation,.odp,.otp,text/html,.html,.htm" className="text-sm" onChange={(event) => setFile(event.target.files?.[0] ?? null)} data-testid="new-deck-file" />
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor="deck-name">{t("slidesApp.name")}</FieldLabel>
            <Input id="deck-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={file?.name.replace(/\.(oneverse|zip|pdf|pptx|ppsx|potx|ppt|pps|pot|odp|otp|html?)$/i, "") || t("slidesApp.untitled")} maxLength={200} autoFocus data-testid="new-deck-name" />
          </Field>
          {choices.length > 0 ? (
            <Field>
              <FieldLabel htmlFor="deck-owner">{t("slidesApp.owner")}</FieldLabel>
              <NativeSelect id="deck-owner" value={owner} onChange={(event) => setOwner(event.target.value)} data-testid="new-deck-owner">
                <option value="">{t("slidesApp.mine")}</option>
                {choices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          {making === "blank" ? (
            <Field>
              <FieldLabel>{t("slidesApp.canvas.layout")}</FieldLabel>
              <LayoutTiles value={layout} onPick={setLayout} />
              <FieldDescription>{t(`slidesApp.canvas.layoutHints.${layout ?? "path"}`)}</FieldDescription>
            </Field>
          ) : null}
          {making === "blank" && layout ? (
            <>
              <Field>
                <FieldLabel htmlFor="deck-topics">{t("slidesApp.canvas.topics")}</FieldLabel>
                <Textarea id="deck-topics" rows={4} value={topics} onChange={(event) => setTopics(event.target.value)} placeholder={t("slidesApp.canvas.topicsPlaceholder")} data-testid="new-deck-topics" />
                <FieldDescription>{t("slidesApp.canvas.topicsHint")}</FieldDescription>
              </Field>
              <Field>
                <FieldLabel>{t("slidesApp.canvas.light")}</FieldLabel>
                <LightChoices value={light} onPick={setLight} />
              </Field>
            </>
          ) : null}
          {making === "blank" ? (
            <Field>
              <FieldLabel>{t("slidesApp.size.title")}</FieldLabel>
              <SlideSizeFields value={size} onChange={setSize} />
            </Field>
          ) : null}
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button type="submit" disabled={busy || (making === "import" && !file) || (making === "blank" && (!usableSize(size) || (!!layout && !named.length)))} data-testid="new-deck-create">
              {busy ? <Spinner /> : null}
              {t("slidesApp.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
