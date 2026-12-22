import { ApiError, DocumentSaver, type ClashChoice, type Merged, type MergedIn, type MergeSides, type SaveState } from "@oneverse/core";
import { useBlocker } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "@oneverse/ui/components/toast";

/** What saving a deck and a quiz differ in. */
export interface DocumentSaving<D extends { revision: number }, S extends { document: D }> {
  send: (id: string, document: D) => Promise<S>;
  read: (id: string) => Promise<S>;
  merge: (sides: MergeSides<D>, choice?: ClashChoice) => Merged<D>;
  /** The API's code for "someone saved it since". */
  changedCode: string;
}

/** Refused as it is, so sending it again changes nothing - unlike signing in again, a pause or a server that's back. */
const isRefused = (error: unknown) => error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);

/**
 * An editor's document, saved as it's changed (issue #776, `DocumentSaver`):
 * a failed save is kept and tried again, at once when the network is back,
 * and leaving the page with changes that couldn't be saved asks first.
 * `kind` stays the same between renders; `onDocument` is given the document
 * to show after each save.
 */
export function useDocumentSaver<D extends { revision: number }, S extends { document: D }>(id: string, kind: DocumentSaving<D, S>, onDocument: (document: D, answer: S, merged: MergedIn<D> | null) => void) {
  const { t } = useTranslation();
  const [state, setState] = useState<SaveState>("saved");
  const [clash, setClash] = useState<Merged<D> | null>(null);
  const saverRef = useRef<DocumentSaver<D, S> | null>(null);
  const latest = useRef({ onDocument, t });
  latest.current = { onDocument, t };

  useEffect(() => {
    const saver = new DocumentSaver<D, S>({
      send: (document) => kind.send(id, document),
      read: () => kind.read(id),
      merge: kind.merge,
      failure: (error) => (error instanceof ApiError && error.code === kind.changedCode ? "changed" : isRefused(error) ? "refused" : "later"),
      onState: setState,
      onDocument: (document, answer, merged) => {
        latest.current.onDocument(document, answer, merged);
        if (merged && !merged.asked) toast(latest.current.t("slidesApp.saves.merged"));
      },
      onClash: setClash,
      onError: (error) => toast.error(latest.current.t(isRefused(error) ? "slidesApp.saves.refused" : "slidesApp.saves.couldnt", { error: error instanceof Error ? error.message : String(error) })),
    });
    saverRef.current = saver;
    setState("saved");
    setClash(null);
    const online = () => {
      if (!saver.isSaved) void saver.flush();
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      // What isn't saved yet is saved on leaving.
      saver.leave();
    };
  }, [id, kind]);

  const unsaved = () => !!saverRef.current && !saverRef.current.isSaved;
  const blocker = useBlocker({
    // Changes on their way are saved after the page is left; those that couldn't be, or wait for an answer, ask first.
    shouldBlockFn: ({ current, next }) => (state === "unsaved" || state === "clash") && unsaved() && current.pathname !== next.pathname,
    enableBeforeUnload: unsaved,
    withResolver: true,
  });
  // Saved while it was asked: nothing to lose any more.
  useEffect(() => {
    if (state === "saved" && blocker.status === "blocked") blocker.proceed();
  }, [state, blocker]);

  return {
    saver: saverRef,
    state,
    clash,
    resolve: useCallback((choice: ClashChoice) => {
      setClash(null);
      saverRef.current?.resolve(choice);
    }, []),
    leaving: blocker.status === "blocked",
    stay: () => blocker.reset?.(),
    /** Leaves, the changes that couldn't be saved let go. */
    leave: () => {
      saverRef.current?.stop();
      blocker.proceed?.();
    },
  };
}
