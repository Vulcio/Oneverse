import { ApiError, DECK_SIZES, deckFlyThrough, emptyDeckDocument, type DeckCanvasLayout, type DeckDocument, type DeckLight, type DeckSummary } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Building2, FileUp, Plus, Presentation, Search, UserRound, UsersRound } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { Textarea } from "@oneverse/ui/components/textarea";
import { ownerKey, ownerRequest, useDeckActions, useOwnerChoices } from "#/components/deck-actions";
import { DeckCard, SelectionBar } from "#/components/deck-card";
import { LayoutTiles, LightChoices } from "#/components/canvas-layout";
import { SlideSizeFields, usableSize } from "#/components/slide-size";
import { browseRailItems, Rail } from "#/components/rail";
import { apiClient } from "#/lib/api-client";
import { cn } from "@oneverse/ui/lib/utils";

/** Which decks the page shows (issue #690): all of them, the last changed first, or those of one's teams and organisations, or the archived ones (issue #867); and whose. */
type DecksView = "all" | "recent" | "shared" | "archived";

/** The decks one can open (issue #646): one's own, one's teams' and organisations'. */
export const Route = createFileRoute("/_protected/decks/")({
  validateSearch: (search: Record<string, unknown>): { view?: DecksView; owner?: string } => ({
    view: search.view === "recent" || search.view === "shared" || search.view === "archived" ? search.view : undefined,
    owner: typeof search.owner === "string" && /^(mine|team:|organization:)/.test(search.owner) ? search.owner : undefined,
  }),
  component: DecksPage,
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function DecksPage() {
  const { t } = useTranslation();
  const { session } = Route.useRouteContext();
  const { view = "all", owner } = Route.useSearch();
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState<"blank" | "import" | null>(null);
  const [query, setQuery] = useState("");
  const archived = view === "archived";
  const showing = useRef(archived);
  const read = useCallback(
    () =>
      void apiClient
        .listDecks({ archived })
        // Another list was opened since.
        .then((found) => (showing.current === archived ? setDecks(found) : null))
        .catch((err: unknown) => setError(message(err))),
    [archived],
  );
  useEffect(() => {
    showing.current = archived;
    setDecks(null);
    read();
  }, [archived, read]);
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
  // Those selected (issue #867), of the ones shown: another filter leaves the others out. `from` is where a range starts.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const from = useRef<string | null>(null);
  const selectable = useMemo(() => shown.filter((deck) => deck.canEdit), [shown]);
  const selected = selectable.filter((deck) => chosen.has(deck.id));
  const none = () => setChosen(new Set());
  const { actions, dialogs, busy } = useDeckActions(() => {
    none();
    read();
  });
  const all = () => setChosen(new Set(selectable.map((deck) => deck.id)));
  const toggle = (id: string, range: boolean) => {
    const next = new Set(selected.map((deck) => deck.id));
    const [a, b] = [selectable.findIndex((deck) => deck.id === from.current), selectable.findIndex((deck) => deck.id === id)];
    if (range && a >= 0) for (const deck of selectable.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(deck.id);
    else if (!next.delete(id)) next.add(id);
    from.current = id;
    setChosen(next);
  };
  const onKeys = useEffectEvent((event: KeyboardEvent) => {
    if (!selected.length || event.defaultPrevented || (event.target instanceof Element && event.target.closest("input:not([type=checkbox]), textarea, select, [role=dialog], [role=menu]"))) return;
    if (event.key === "Escape") none();
    else if (event.key === "Delete") actions.remove(selected);
    else if (event.key.toLowerCase() === "a" && (event.ctrlKey || event.metaKey)) all();
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeys(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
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
          {selected.length ? <SelectionBar decks={selected} all={selected.length === selectable.length} archived={archived} busy={busy} actions={actions} onAll={all} onNone={none} /> : null}
          <label className={cn("relative flex max-w-sm flex-1 items-center", selected.length && "hidden")}>
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
            <span className="sr-only">{t("slidesApp.browse.search")}</span>
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("slidesApp.browse.search")} className="h-9 pl-8" data-testid="decks-search" />
          </label>
          <span className={cn("flex-1", selected.length && "hidden")} />
          <Button variant="outline" className={selected.length ? "hidden" : undefined} onClick={() => setMaking("import")} data-testid="import-file">
            <FileUp />
            <span className="max-sm:sr-only">{t("slidesApp.importFile")}</span>
          </Button>
          <Button className={selected.length ? "hidden" : undefined} onClick={() => setMaking("blank")} data-testid="new-deck">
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
          {decks && shown.length === 0 ? <p className="text-muted-foreground">{decks.length === 0 ? t(archived ? "slidesApp.browse.archivedNone" : "slidesApp.empty") : t("slidesApp.browse.none")}</p> : null}
          {shown.length > 0 ? (
            <ul className="grid grid-cols-1 gap-x-5 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" data-testid="deck-list">
              {shown.map((deck) => (
                <DeckCard key={deck.id} deck={deck} actions={actions} selecting={{ any: selected.length > 0, selected: chosen.has(deck.id), with: selected, toggle: (range) => toggle(deck.id, range) }} />
              ))}
            </ul>
          ) : null}
        </div>
      </main>
      {dialogs}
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
  const choices = useOwnerChoices(making !== null) ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (making === "import" && !file) return;
    setBusy(true);
    setError(null);
    try {
      const deck = await apiClient.createDeck({
        name: name.trim() || file?.name.replace(/\.(oneverse|zip|pdf|pptx|ppsx|potx|ppt|pps|pot|odp|otp|html?)$/i, "") || t("slidesApp.untitled"),
        ...ownerRequest(owner),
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
