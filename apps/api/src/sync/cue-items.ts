import { cueItem, deckQuizIds, readArrangementDocument, readDeckDocument, readQuizDocument, setItemQuizDocument, type DeckQuizzes, readItemText, readSongDocument, renderChart, setItemSlides, type CueItem, type ScreenSlide } from "@oneverse/core";
import type { PrismaService } from "../prisma/prisma.service.js";

/**
 * A set's items as a cue sees them (issue #322): where each one's sections
 * start, as every client cuts it (setItemSlides), and its slides' key. A
 * song's lyrics and a text's paragraphs are known here; a passage's verses
 * aren't read for it (a YouVersion one never is): it's one section, no key.
 */
export async function setCueItems(prisma: PrismaService, setId: string): Promise<CueItem[]> {
  return (await setItemsCut(prisma, setId)).map((item) => cueItem(item.id, item.slides));
}

/** A set's items in order, or `ids` of them, each with its slides as every client cuts them; null when they aren't known here (a passage's). */
export async function setItemsCut(prisma: PrismaService, setId: string, ids?: string[]): Promise<{ id: string; slides: ScreenSlide[] | null }[]> {
  const items = await prisma.client.setlistItem.findMany({
    where: { setlistId: setId, ...(ids && { id: { in: ids } }) },
    orderBy: { position: "asc" },
    select: { id: true, kind: true, text: true, deck: { select: { document: true } }, quiz: { select: { id: true, name: true, document: true } }, songVersion: { select: { id: true, documentJson: true } }, arrangement: { select: { documentJson: true } } },
  });
  // Quiz slides' quizzes (issue #709): each question is its steps, as every screen cuts it.
  const quizIds = [...new Set(items.flatMap((item) => [...(item.deck ? deckQuizIds(readDeckDocument(item.deck.document)) : []), ...(item.quiz ? [item.quiz.id] : [])]))];
  const quizzes: DeckQuizzes = Object.fromEntries(
    (quizIds.length ? await prisma.client.quiz.findMany({ where: { id: { in: quizIds } }, select: { id: true, name: true, document: true } }) : []).map((quiz) => [quiz.id, { name: quiz.name, document: readQuizDocument(quiz.document), files: [] }]),
  );
  const slides = (item: (typeof items)[number]): ScreenSlide[] | null => {
    if (item.kind === "TEXT") {
      const text = readItemText(item.text);
      return text ? setItemSlides({ text }) : null;
    }
    // A deck (issue #646): its slides as every screen cuts them.
    if (item.deck) return setItemSlides({ deck: { slides: readDeckDocument(item.deck.document).slides, quizzes } });
    // A quiz on its own (issue #709): its one Quiz slide's steps.
    if (item.quiz) return setItemSlides({ deck: { slides: setItemQuizDocument(item.quiz.id, item.id).slides, quizzes } });
    if (!item.songVersion) return null;
    const document = readSongDocument(item.songVersion.documentJson);
    const arrangement = item.arrangement ? readArrangementDocument(item.arrangement.documentJson, document, item.songVersion.id, () => "a").document : null;
    return setItemSlides({ chart: renderChart(document, arrangement) });
  };
  return items.map((item) => ({ id: item.id, slides: slides(item) }));
}
