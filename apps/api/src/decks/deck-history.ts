import { readDeckDocument, type DeckDocument } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { currentAgent } from "../agents/agent-context.js";

/** The newest saves a deck's history keeps (issue #646). */
export const DECK_HISTORY_KEPT = 100;

/** The Worker's job: which deck, which of its files, and who asked. */
export interface DeckImportJob {
  deckId: string;
  fileId: string;
  userId: string;
  name: string;
}

/**
 * Saves a deck's document (issue #646) if it was edited from the revision
 * saved now - false when someone saved since - keeping the one it replaces
 * in its history (the newest DECK_HISTORY_KEPT), and bumping the revision.
 * In the caller's transaction; the row is locked first, so two saves can't
 * both pass the check.
 */
export async function saveDeckDocument(tx: Prisma.TransactionClient, deckId: string, document: DeckDocument, userId: string | null, options: { name?: string } = {}): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM "Deck" WHERE id = ${deckId} FOR UPDATE`;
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
