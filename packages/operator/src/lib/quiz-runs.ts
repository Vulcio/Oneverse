import { deckQuizIds, setItemDeck, type QuizRunView, type SetlistOfflineCopy } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useLive, useOperatorHost } from "../host";

/** Whether a set shows any quiz (issue #709): a quiz on its own, or a deck with a Quiz slide. */
export function setShowsQuizzes(copy: Pick<SetlistOfflineCopy, "songs"> | null): boolean {
  return !!copy?.songs.some((view) => {
    const deck = setItemDeck(view);
    return !!deck && deckQuizIds(deck.document).length > 0;
  });
}

/**
 * The set's quizzes played from Live (issue #709), by quiz, as its screens
 * show them: read again when what's presented changes, and each time one of
 * them changes. Nothing is read for a set showing no quiz.
 */
export function useOperatorQuizRuns(shows: boolean): Record<string, QuizRunView> {
  const host = useOperatorHost();
  const { session, quizChanged } = useLive();
  const [runs, setRuns] = useState<Record<string, QuizRunView>>({});
  const presenting = JSON.stringify(session?.presenting ?? null);
  useEffect(() => {
    if (!shows || !host.quizRuns) return;
    let stale = false;
    host.quizRuns
      .load()
      .then((list) => {
        if (!stale) setRuns(Object.fromEntries(list.map((run) => [run.quizId, run])));
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [host, shows, presenting, quizChanged]);
  return runs;
}
