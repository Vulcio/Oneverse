import { readDeckDocument, type DeckDocument, type DeckImporting, type DeckLeftOut } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { currentAgent } from "../agents/agent-context.js";

/** The newest saves a deck's history keeps (issue #646). */
export const DECK_HISTORY_KEPT = 100;

/** The Worker's job: which deck, which of its files, and who asked. */
export interface DeckImportJob {
  deckId: string;
  fileId: string;
  userId: string;
  name: string;
  /** The deck's files made so far, taken away if it starts again. */
  kept?: { id: string; storageKey: string }[];
}

/** Whether the deck is making slides from this file: it waits for the Worker, or the Worker is at it. */
export function isImporting(importing: unknown, fileId?: string): boolean {
  const one = importing as DeckImporting | null;
  return !!one && (one.state === "waiting" || one.state === "working") && (fileId === undefined || one.fileId === fileId);
}

/** The same, as a condition on a deck. */
export function importingWhere(deckId: string, fileId: string): Prisma.DeckWhereInput {
  return { id: deckId, AND: [{ importing: { path: ["fileId"], equals: fileId } }, { OR: ["waiting", "working"].map((state) => ({ importing: { path: ["state"], equals: state } })) }] };
}

/** The deck's row held until the transaction ends: what's read from it now is what's saved until then. */
export async function lockDeck(tx: Prisma.TransactionClient, deckId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Deck" WHERE id = ${deckId} FOR UPDATE`;
}

/**
 * What became of a speaker's file made into a deck (issue #835,
 * `TeamEventFile.made`): the deck's revision with its slides just in, what
 * the speaker is shown whatever the team changes since; or that it failed.
 */
export type SlidesMade = { revision: number; leftOut?: DeckLeftOut } | { failed: true };

/** Kept with the speaker's file the deck was made from, if it was; the first time only, not for what's imported into the deck later. */
export async function recordSlidesMade(db: Pick<Prisma.TransactionClient, "teamEventFile">, deckId: string, made: SlidesMade): Promise<void> {
  await db.teamEventFile.updateMany({ where: { deckId, made: { equals: Prisma.DbNull } }, data: { made } });
}

/**
 * Saves a deck's document (issue #646) if it was edited from the revision
 * saved now - false when someone saved since - keeping the one it replaces
 * in its history (the newest DECK_HISTORY_KEPT), and bumping the revision.
 * In the caller's transaction; the row is locked first, so two saves can't
 * both pass the check.
 */
export async function saveDeckDocument(tx: Prisma.TransactionClient, deckId: string, document: DeckDocument, userId: string | null, options: { name?: string } = {}): Promise<boolean> {
  await lockDeck(tx, deckId);
  const deck = await tx.deck.findUniqueOrThrow({ where: { id: deckId }, select: { name: true, document: true } });
  const current = readDeckDocument(deck.document);
  if (current.revision !== document.revision) return false;
  await tx.deckRevision.create({ data: { deckId, revision: current.revision, name: deck.name, document: current as unknown as Prisma.InputJsonValue, userId, viaApp: currentAgent()?.name.slice(0, 100) ?? null } });
  const next: DeckDocument = { ...document, revision: current.revision + 1 };
  await tx.deck.update({ where: { id: deckId }, data: { document: next as unknown as Prisma.InputJsonValue, ...(options.name && { name: options.name }) } });
  const old = await tx.deckRevision.findMany({ where: { deckId }, select: { id: true }, orderBy: { revision: "desc" }, skip: DECK_HISTORY_KEPT });
  if (old.length > 0) await tx.deckRevision.deleteMany({ where: { id: { in: old.map((one) => one.id) } } });
  return true;
}
