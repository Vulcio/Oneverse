import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FileDrop } from "@oneverse/ui/components/file-drop";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { ownerRequest } from "#/components/deck-actions";
import { importAsDeck, importedName, isImportable, useNotTaken } from "#/lib/import-file";

/** A dropped file on its way to the server. `deckId`: the presentation made for it, once there's one. */
export interface DroppedFile {
  key: number;
  name: string;
  deckId?: string;
}

/**
 * Files dropped anywhere on the list of presentations (issue #876), folders
 * too: each is made into a presentation of `owner` ("" is oneself, else
 * `team:<id>` or `organization:<id>`), one after the other. `cover` is what
 * shows over the page while files are held over it, with where they'd go;
 * `send` sends files chosen elsewhere the same way.
 */
export function useDropImport({ owner, ownerName, paused, onStart, onSent }: { owner: string; ownerName: string | null; /** A dialog is open: files aren't taken behind it. */ paused: boolean; onStart: (owner: string) => void; /** One of them is on the server; `alone` when it was dropped on its own. */ onSent: (deckId: string, alone: boolean) => Promise<unknown> }): { sending: DroppedFile[]; cover: ReactNode; send: (files: File[], owner: string) => void } {
  const { t } = useTranslation();
  const notTaken = useNotTaken();
  const [sending, setSending] = useState<DroppedFile[]>([]);
  const keys = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // As the page is once a file is sent, not as it was when it was dropped.
  const sent = useRef(onSent);
  useEffect(() => {
    sent.current = onSent;
  });

  const send = (files: File[], to: string) => {
    if (!files.length) return;
    onStart(to);
    const batch = files.map((file) => ({ file, key: ++keys.current }));
    setSending((all) => [...all, ...batch.map(({ file, key }) => ({ key, name: importedName(file) || file.name }))]);
    for (const { file, key } of batch) {
      // One at a time, also after those dropped before.
      queue.current = queue.current.then(async () => {
        try {
          const id = await importAsDeck(file, importedName(file) || t("slidesApp.untitled"), ownerRequest(to), (deckId) => setSending((all) => all.map((one) => (one.key === key ? { ...one, deckId } : one))));
          await sent.current(id, batch.length === 1);
        } catch (error) {
          toast.error(t("slidesApp.drop.failed", { name: file.name, error: error instanceof Error ? error.message : String(error) }));
        }
        setSending((all) => all.filter((one) => one.key !== key));
      });
    }
  };
  const take = (files: File[]) => {
    const refused = notTaken(files);
    if (refused) toast.error(refused);
    send(files.filter(isImportable), owner);
  };
  // Leaving while files are being sent would lose them: the browser asks.
  const busy = sending.length > 0;
  useEffect(() => {
    if (!busy) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);

  return {
    sending,
    send,
    cover: (
      <FileDrop onFiles={take} paused={paused} title={t("slidesApp.drop.title")} className="absolute">
        <p className="text-muted-foreground">{ownerName ? t("slidesApp.drop.forOwner", { name: ownerName }) : t("slidesApp.drop.forMe")}</p>
        <p className="text-sm text-muted-foreground">{t("slidesApp.drop.kinds")}</p>
      </FileDrop>
    ),
  };
}

/** A dropped file's place in the list until it's on the server. */
export function SendingCard({ file }: { file: DroppedFile }) {
  const { t } = useTranslation();
  return (
    <li className="flex flex-col gap-2" data-testid="deck-sending">
      <span className="flex aspect-video items-center justify-center rounded-md border border-dashed bg-muted">
        <Spinner />
      </span>
      <span className="flex flex-col">
        <span className="truncate font-medium">{file.name}</span>
        <span className="text-xs text-muted-foreground">{t("slidesApp.drop.sending")}</span>
      </span>
    </li>
  );
}
