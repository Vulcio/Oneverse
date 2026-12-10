import { ApiError, DECK_SIZES, emptyDeckDocument, type DeckDocument, type DeckSummary, type MyOrganizations, type TeamSummary } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FileUp, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { SlideSizeFields, usableSize } from "#/components/slide-size";
import { SlideThumb } from "#/components/slide-thumb";
import { apiClient } from "#/lib/api-client";

/** The decks one can open (issue #646): one's own, one's teams' and organisations'. */
export const Route = createFileRoute("/_protected/decks/")({
  component: DecksPage,
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function DecksPage() {
  const { t } = useTranslation();
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState<"blank" | "import" | null>(null);
  useEffect(() => {
    apiClient
      .listDecks()
      .then(setDecks)
      .catch((err: unknown) => setError(message(err)));
  }, []);
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-2xl font-semibold">{t("slidesApp.decks")}</h1>
        <Button variant="outline" onClick={() => setMaking("import")} data-testid="import-file">
          <FileUp />
          {t("slidesApp.importFile")}
        </Button>
        <Button onClick={() => setMaking("blank")} data-testid="new-deck">
          <Plus />
          {t("slidesApp.newDeck")}
        </Button>
      </div>
      {error ? <FieldError>{error}</FieldError> : null}
      {decks === null && !error ? <Spinner label={t("common.loading")} /> : null}
      {decks && decks.length === 0 ? <p className="text-muted-foreground">{t("slidesApp.empty")}</p> : null}
      {decks && decks.length > 0 ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid="deck-list">
          {decks.map((deck) => (
            <li key={deck.id}>
              <Link to="/decks/$deckId" params={{ deckId: deck.id }} className="group flex flex-col gap-2" data-testid="deck-card">
                <SlideThumb size={deck.size} slide={deck.firstSlide} files={deck.firstSlideFiles} brand={deck.brand} className="transition-colors group-hover:border-primary" />
                <span className="flex flex-col">
                  <span className="truncate font-medium">{deck.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[t("slidesApp.slides", { count: deck.slides }), deck.ownerName].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <NewDeckDialog making={making} onClose={() => setMaking(null)} />
    </main>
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
        name: name.trim() || file?.name.replace(/\.(pdf|pptx|ppsx|potx)$/i, "") || t("slidesApp.untitled"),
        ...(scope === "team" ? { teamId: id } : scope === "organization" ? { organizationId: id } : {}),
        // Its slide size (issue #680); an imported file brings its own.
        ...(making === "blank" ? { document: emptyDeckDocument(size) } : {}),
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
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{making === "import" ? t("slidesApp.importFile") : t("slidesApp.newDeckTitle")}</DialogTitle>
            {making === "import" ? <DialogDescription>{t("slidesApp.importFileHint")}</DialogDescription> : null}
          </DialogHeader>
          {making === "import" ? (
            <Field>
              <input ref={input} type="file" accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,.pptx,.ppsx,.potx" className="text-sm" onChange={(event) => setFile(event.target.files?.[0] ?? null)} data-testid="new-deck-file" />
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor="deck-name">{t("slidesApp.name")}</FieldLabel>
            <Input id="deck-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={file?.name.replace(/\.(pdf|pptx|ppsx|potx)$/i, "") || t("slidesApp.untitled")} maxLength={200} autoFocus data-testid="new-deck-name" />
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
              <FieldLabel>{t("slidesApp.size.title")}</FieldLabel>
              <SlideSizeFields value={size} onChange={setSize} />
            </Field>
          ) : null}
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button type="submit" disabled={busy || (making === "import" && !file) || (making === "blank" && !usableSize(size))} data-testid="new-deck-create">
              {busy ? <Spinner /> : null}
              {t("slidesApp.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
