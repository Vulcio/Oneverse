import type { DeckSummary } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { Archive, ArchiveRestore, Copy, Download, Ellipsis, ExternalLink, FolderInput, Pencil, Presentation, SquareCheck, Trash2 } from "lucide-react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ContextMenu, ContextMenuTrigger } from "@oneverse/ui/components/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLinkItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { cn } from "@oneverse/ui/lib/utils";
import type { DeckActions } from "#/components/deck-actions";
import { SlideThumb } from "#/components/slide-thumb";

/** How a card is part of a selection: `any` once one is selected, `with` the others selected when it is too. */
export interface DeckSelecting {
  any: boolean;
  selected: boolean;
  with: DeckSummary[];
  toggle: (range: boolean) => void;
}

/**
 * A presentation on the list, with what can be done to it without opening it
 * (issue #867): from a right click or a long press, or its … button. While
 * some are selected, pressing a card selects it, and a selected one's menu is
 * for all of them.
 */
export function DeckCard({ deck, actions, selecting }: { deck: DeckSummary; actions: DeckActions; selecting: DeckSelecting }) {
  const { t } = useTranslation();
  const together = selecting.selected && selecting.with.length > 1 ? selecting.with : null;
  const onPress = (event: MouseEvent) => {
    if (!deck.canEdit || !(selecting.any || event.shiftKey || event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    selecting.toggle(event.shiftKey);
  };
  const items = together ? (
    <>
      <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("slidesApp.deckMenu.selected", { count: together.length })}</p>
      <SharedItems decks={together} archived={!!deck.archivedAt} actions={actions} />
    </>
  ) : (
    <>
      <DropdownMenuLinkItem render={<Link to="/decks/$deckId" params={{ deckId: deck.id }} />} data-testid="deck-menu-open">
        <Presentation className="size-4" />
        {t("slidesApp.deckMenu.open")}
      </DropdownMenuLinkItem>
      <DropdownMenuLinkItem render={<Link to="/decks/$deckId" params={{ deckId: deck.id }} target="_blank" />}>
        <ExternalLink className="size-4" />
        {t("slidesApp.deckMenu.openTab")}
      </DropdownMenuLinkItem>
      <DropdownMenuSeparator />
      {deck.canEdit ? (
        <>
          <DropdownMenuItem onClick={() => selecting.toggle(false)} data-testid="deck-menu-select">
            <SquareCheck className="size-4" />
            {t("slidesApp.deckMenu.select")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => actions.rename(deck)} data-testid="deck-menu-rename">
            <Pencil className="size-4" />
            {t("slidesApp.deckMenu.rename")}
          </DropdownMenuItem>
        </>
      ) : null}
      <DropdownMenuItem onClick={() => actions.duplicate(deck)} data-testid="deck-menu-duplicate">
        <Copy className="size-4" />
        {t("slidesApp.deckMenu.duplicate")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => actions.download(deck)}>
        <Download className="size-4" />
        {t("slidesApp.export.oneverse")}
      </DropdownMenuItem>
      {deck.canEdit ? (
        <>
          <DropdownMenuSeparator />
          <SharedItems decks={[deck]} archived={!!deck.archivedAt} actions={actions} />
        </>
      ) : null}
    </>
  );
  return (
    <li>
      <ContextMenu>
        <ContextMenuTrigger className="group/card relative">
          <Link to="/decks/$deckId" params={{ deckId: deck.id }} onClick={onPress} className="group flex flex-col gap-2 select-none" data-testid="deck-card">
            <SlideThumb size={deck.size} slide={deck.firstSlide} files={deck.firstSlideFiles} brand={deck.brand} className={cn("transition-colors group-hover:border-primary", selecting.selected && "border-primary ring-2 ring-primary")} />
            <span className="flex flex-col pr-10">
              <span className="truncate font-medium">{deck.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {[deck.ownerName ?? t("slidesApp.mine"), t("slidesApp.slides", { count: deck.slides }), t("slidesApp.browse.edited", { when: new Date(deck.updatedAt).toLocaleDateString() })].join(" · ")}
              </span>
            </span>
          </Link>
          {deck.canEdit ? (
            <label className={cn("absolute top-0 left-0 flex p-2 transition-opacity", selecting.any ? "" : "opacity-0 group-hover/card:opacity-100 focus-within:opacity-100")}>
              <input type="checkbox" checked={selecting.selected} onChange={(event) => selecting.toggle((event.nativeEvent as unknown as globalThis.MouseEvent).shiftKey)} className="size-5 accent-primary" aria-label={t("slidesApp.deckMenu.selectOne", { name: deck.name })} data-testid="deck-select" />
            </label>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="absolute right-0 bottom-0 size-9" aria-label={`${t("slidesApp.more")}: ${deck.name}`} title={t("slidesApp.more")} data-testid="deck-card-more" />}>
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{items}</DropdownMenuContent>
          </DropdownMenu>
        </ContextMenuTrigger>
        <DropdownMenuContent align="start" data-testid="deck-context-menu">
          {items}
        </DropdownMenuContent>
      </ContextMenu>
    </li>
  );
}

/** What's done to one or to several alike. */
function SharedItems({ decks, archived, actions }: { decks: DeckSummary[]; archived: boolean; actions: DeckActions }) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuItem onClick={() => actions.move(decks)} data-testid="deck-menu-move">
        <FolderInput className="size-4" />
        {t("slidesApp.deckMenu.move")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => actions.archive(decks, !archived)} data-testid="deck-menu-archive">
        {archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
        {archived ? t("slidesApp.deckMenu.unarchive") : t("slidesApp.deckMenu.archive")}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={() => actions.remove(decks)} data-testid="deck-menu-delete">
        <Trash2 className="size-4" />
        {t("slidesApp.deckMenu.delete")}
      </DropdownMenuItem>
    </>
  );
}

/** What's done to the selected ones, in place of the list's own header. */
export function SelectionBar({ decks, all, archived, busy, actions, onAll, onNone }: { decks: DeckSummary[]; /** Every one that could be is. */ all: boolean; archived: boolean; busy: boolean; actions: DeckActions; onAll: () => void; onNone: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2" role="toolbar" aria-label={t("slidesApp.deckMenu.selected", { count: decks.length })} data-testid="deck-selection">
      <span className="truncate font-medium tabular-nums" aria-live="polite">
        {t("slidesApp.deckMenu.selected", { count: decks.length })}
      </span>
      <Button variant="ghost" size="sm" onClick={all ? onNone : onAll} data-testid="deck-select-all">
        {all ? t("slidesApp.deckMenu.selectNone") : t("slidesApp.deckMenu.selectAll")}
      </Button>
      <span className="flex-1" />
      <Button variant="outline" disabled={busy} onClick={() => actions.move(decks)} data-testid="deck-selection-move">
        <FolderInput />
        <span className="max-md:sr-only">{t("slidesApp.deckMenu.move")}</span>
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => actions.archive(decks, !archived)} data-testid="deck-selection-archive">
        {archived ? <ArchiveRestore /> : <Archive />}
        <span className="max-md:sr-only">{archived ? t("slidesApp.deckMenu.unarchive") : t("slidesApp.deckMenu.archive")}</span>
      </Button>
      <Button variant="destructive" disabled={busy} onClick={() => actions.remove(decks)} data-testid="deck-selection-delete">
        <Trash2 />
        <span className="max-md:sr-only">{t("slidesApp.deckMenu.delete")}</span>
      </Button>
      <Button variant="ghost" onClick={onNone} data-testid="deck-selection-close">
        {t("common.cancel")}
      </Button>
    </div>
  );
}
