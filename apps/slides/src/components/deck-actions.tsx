import type { DeckSummary, MoveDeckRequest, MyOrganizations, TeamSummary } from "@oneverse/core";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { DeckShareDialog } from "#/components/deck-share-dialog";
import { apiClient } from "#/lib/api-client";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Whose a presentation can be, but one's own: the teams and organisations one runs, as `team:<id>` and `organization:<id>`. Null until they're read, once `wanted`. */
export function useOwnerChoices(wanted: boolean): { value: string; label: string }[] | null {
  const [owners, setOwners] = useState<{ teams: TeamSummary[]; organizations: MyOrganizations["organizations"] } | null>(null);
  useEffect(() => {
    if (!wanted || owners) return;
    Promise.all([apiClient.listTeams(), apiClient.listMyOrganizations()])
      .then(([teams, mine]) => setOwners({ teams: teams.filter((team) => team.currentUserRole === "ADMIN"), organizations: mine.organizations.filter((one) => one.currentUserRole === "ADMIN") }))
      .catch(() => setOwners({ teams: [], organizations: [] }));
  }, [wanted, owners]);
  return owners && [...owners.teams.map((team) => ({ value: `team:${team.id}`, label: team.name })), ...owners.organizations.map((one) => ({ value: `organization:${one.id}`, label: one.name }))];
}

/** An owner chosen, as the API takes it; "" is oneself. */
export function ownerRequest(owner: string): MoveDeckRequest {
  const [scope, id] = owner.split(":");
  return scope === "team" ? { teamId: id } : scope === "organization" ? { organizationId: id } : {};
}

/** Whose a deck is, as the list's filters name it: mine, team:<id>, organization:<id>, or user:<id> for someone else's shared with one (issue #921). */
export const ownerKey = (deck: DeckSummary) => (deck.ownerScope === "TEAM" ? `team:${deck.ownerTeamId}` : deck.ownerScope === "ORGANIZATION" ? `organization:${deck.ownerOrganizationId}` : deck.ownerName ? `user:${deck.ownerUserId}` : "mine");

/** Whether it's theirs to share, give away, put away or delete, rather than only to change. */
export const manages = (deck: Pick<DeckSummary, "canEdit" | "canManage">) => deck.canManage ?? deck.canEdit;

export interface DeckActions {
  rename: (deck: DeckSummary) => void;
  duplicate: (deck: DeckSummary) => void;
  download: (deck: DeckSummary) => void;
  /** Who it's shared with (issue #921), and its public link (issue #905). */
  share: (deck: DeckSummary) => void;
  /** Gives back one shared with them. */
  leave: (deck: DeckSummary) => void;
  /** Those done to several at once. */
  move: (decks: DeckSummary[]) => void;
  archive: (decks: DeckSummary[], archived: boolean) => void;
  remove: (decks: DeckSummary[]) => void;
}

/**
 * What the list does with presentations without opening them (issue #867),
 * one or several, and the dialogs it asks in. `changed` is called once each
 * is done, for the list to be read again. One that can't be done doesn't stop
 * the others: the reason is said.
 */
export function useDeckActions(changed: () => void): { actions: DeckActions; dialogs: ReactNode; busy: boolean } {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<{ what: "rename" | "move" | "remove" | "share" | "leave"; decks: DeckSummary[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const each = async (decks: DeckSummary[], run: (deck: DeckSummary) => Promise<unknown>): Promise<DeckSummary[]> => {
    setBusy(true);
    const done: DeckSummary[] = [];
    const reasons = new Set<string>();
    for (const deck of decks) {
      try {
        await run(deck);
        done.push(deck);
      } catch (err) {
        reasons.add(message(err));
      }
    }
    for (const reason of reasons) toast.error(reason);
    setBusy(false);
    if (done.length) changed();
    return done;
  };
  const archive = async (decks: DeckSummary[], archived: boolean, undoing = false) => {
    const done = await each(decks, (deck) => apiClient.updateDeck(deck.id, { archived }));
    if (done.length && !undoing) toast.success(t(archived ? "slidesApp.deckMenu.archived" : "slidesApp.deckMenu.unarchived", { count: done.length }), { action: { label: t("slidesApp.deckMenu.undo"), onClick: () => void archive(done, !archived, true) } });
  };
  const close = () => setAsking(null);
  const decks = asking?.decks ?? [];
  return {
    busy,
    actions: {
      rename: (deck) => setAsking({ what: "rename", decks: [deck] }),
      duplicate: (deck) => void each([deck], (one) => apiClient.duplicateDeck(one.id, { name: t("slidesApp.deckMenu.copyName", { name: one.name.slice(0, 180) }) })),
      download: (deck) =>
        void apiClient
          .downloadDeck(deck.id)
          .then(({ url }) => {
            const link = document.createElement("a");
            link.href = url;
            link.click();
          })
          .catch((err: unknown) => toast.error(message(err))),
      share: (deck) => setAsking({ what: "share", decks: [deck] }),
      leave: (deck) => setAsking({ what: "leave", decks: [deck] }),
      move: (chosen) => setAsking({ what: "move", decks: chosen }),
      archive: (chosen, archived) => void archive(chosen, archived),
      remove: (chosen) => setAsking({ what: "remove", decks: chosen }),
    },
    dialogs: (
      <>
        <RenameDialog deck={asking?.what === "rename" ? decks[0]! : null} busy={busy} onClose={close} onRename={async (deck, name) => void ((await each([deck], () => apiClient.updateDeck(deck.id, { name }))).length && close())} />
        {asking?.what === "share" ? <DeckShareDialog deck={decks[0]!} onChanged={changed} onClose={close} /> : null}
        <LeaveDialog deck={asking?.what === "leave" ? decks[0]! : null} busy={busy} onClose={close} onLeave={async (deck) => void ((await each([deck], () => apiClient.leaveDeck(deck.id))).length && close())} />
        <MoveDialog decks={asking?.what === "move" ? decks : null} busy={busy} onClose={close} onMove={async (owner) => void ((await each(decks, (deck) => apiClient.moveDeck(deck.id, ownerRequest(owner)))).length && close())} />
        <DeleteDecksDialog decks={asking?.what === "remove" ? decks : null} busy={busy} onClose={close} onDelete={async () => void ((await each(decks, (deck) => apiClient.deleteDeck(deck.id))).length && close())} />
      </>
    ),
  };
}

function RenameDialog({ deck, busy, onClose, onRename }: { deck: DeckSummary | null; busy: boolean; onClose: () => void; onRename: (deck: DeckSummary, name: string) => void }) {
  const { t } = useTranslation();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (!deck || !name) return;
    if (name === deck.name) onClose();
    else onRename(deck, name);
  };
  return (
    <Dialog open={deck !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t("slidesApp.deckMenu.renameTitle")}</DialogTitle>
          </DialogHeader>
          <Input name="name" defaultValue={deck?.name} required maxLength={200} autoFocus onFocus={(event) => event.target.select()} aria-label={t("slidesApp.name")} data-testid="deck-rename-name" />
          <Buttons busy={busy} onClose={onClose} label={t("slidesApp.deckMenu.save")} testId="deck-rename-save" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveDialog({ decks, busy, onClose, onMove }: { decks: DeckSummary[] | null; busy: boolean; onClose: () => void; onMove: (owner: string) => void }) {
  const { t } = useTranslation();
  const choices = useOwnerChoices(decks !== null);
  // Where they are now, when it's the same for all.
  const now = new Set(decks?.map(ownerKey));
  const current = now.size === 1 ? [...now][0]!.replace(/^mine$/, "") : "";
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const owner = String(new FormData(event.currentTarget).get("owner"));
    if (now.size === 1 && owner === current) onClose();
    else onMove(owner);
  };
  return (
    <Dialog open={decks !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t("slidesApp.deckMenu.moveTitle")}</DialogTitle>
            <DialogDescription>{t("slidesApp.deckMenu.moveHint")}</DialogDescription>
          </DialogHeader>
          {choices ? (
            <NativeSelect name="owner" defaultValue={current} aria-label={t("slidesApp.owner")} data-testid="deck-move-owner">
              <option value="">{t("slidesApp.mine")}</option>
              {choices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </NativeSelect>
          ) : (
            <Spinner label={t("common.loading")} />
          )}
          <Buttons busy={busy || !choices} onClose={onClose} label={t("slidesApp.deckMenu.moveSave")} testId="deck-move-save" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks before giving back a presentation shared with them (null: closed): only its owner can share it again. */
function LeaveDialog({ deck, busy, onClose, onLeave }: { deck: DeckSummary | null; busy: boolean; onClose: () => void; onLeave: (deck: DeckSummary) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={deck !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-md" data-testid="deck-leave-dialog">
        <DialogHeader>
          <DialogTitle>{t("slidesApp.share.leaveTitle", { name: deck?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("slidesApp.share.leaveConfirm")}</DialogDescription>
        </DialogHeader>
        <Buttons busy={busy} onClose={onClose} onConfirm={() => deck && onLeave(deck)} label={t("slidesApp.share.leave")} testId="deck-leave-confirm" />
      </DialogContent>
    </Dialog>
  );
}

/** Asks before deleting presentations (null: closed), from the list or from the one open. */
export function DeleteDecksDialog({ decks, busy, onClose, onDelete }: { decks: { name: string }[] | null; busy: boolean; onClose: () => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const one = decks?.length === 1 ? decks[0]! : null;
  return (
    <Dialog open={decks !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-md" data-testid="deck-delete-dialog">
        <DialogHeader>
          <DialogTitle>{one ? t("slidesApp.deleteDeckTitle", { name: one.name }) : t("slidesApp.deckMenu.deleteTitle", { count: decks?.length ?? 0 })}</DialogTitle>
          <DialogDescription>{one ? t("slidesApp.deleteDeckConfirm") : t("slidesApp.deckMenu.deleteConfirm")}</DialogDescription>
        </DialogHeader>
        <Buttons busy={busy} onClose={onClose} onConfirm={onDelete} label={t("slidesApp.delete")} testId="deck-delete-confirm" />
      </DialogContent>
    </Dialog>
  );
}

/** Cancel, and what the dialog does: its form's, or, with `onConfirm`, something that can't be undone. */
function Buttons({ busy, onClose, onConfirm, label, testId }: { busy: boolean; onClose: () => void; onConfirm?: () => void; label: string; testId: string }) {
  const { t } = useTranslation();
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button type={onConfirm ? "button" : "submit"} variant={onConfirm ? "destructive" : "default"} disabled={busy} onClick={onConfirm} data-testid={testId}>
        {busy ? <Spinner /> : null}
        {label}
      </Button>
    </DialogFooter>
  );
}
