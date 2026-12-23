import { FileUp } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { droppedFiles } from "@oneverse/ui/lib/dropped-files";
import { ownerRequest } from "#/components/deck-actions";
import { importAsDeck, importedName, isImportable } from "#/lib/import-file";

/** A dropped file on its way to the server. `deckId`: the presentation made for it, once there's one. */
export interface DroppedFile {
  key: number;
  name: string;
  deckId?: string;
}

/** How many file names a message lists. */
const NAMED = 3;

/**
 * Files dropped anywhere on the list of presentations (issue #876), folders
 * too: each is made into a presentation of `owner` ("" is oneself, else
 * `team:<id>` or `organization:<id>`), one after the other. `cover` is what
 * shows over the page while files are held over it, with where they'd go.
 */
export function useDropImport({ owner, ownerName, paused, onStart, onSent }: { owner: string; ownerName: string | null; /** A dialog is open: files aren't taken behind it. */ paused: boolean; onStart: () => void; /** One of them is on the server. */ onSent: () => Promise<unknown> }): { sending: DroppedFile[]; cover: ReactNode } {
  const { t } = useTranslation();
  const [sending, setSending] = useState<DroppedFile[]>([]);
  const [over, setOver] = useState(false);
  const keys = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const take = async (transfer: DataTransfer) => {
    const files = await droppedFiles(transfer);
    const taken = files.filter(isImportable);
    const others = files.filter((file) => !isImportable(file));
    if (others.length) {
      const names = others.slice(0, NAMED).map((file) => file.name).join(", ");
      toast.error(t("slidesApp.drop.notTaken", { count: others.length, names: others.length > NAMED ? `${names}…` : names }));
    }
    if (!taken.length) return;
    onStart();
    const batch = taken.map((file) => ({ file, key: ++keys.current }));
    setSending((all) => [...all, ...batch.map(({ file, key }) => ({ key, name: importedName(file) || file.name }))]);
    for (const { file, key } of batch) {
      // One at a time, also after those dropped before.
      queue.current = queue.current.then(async () => {
        try {
          await importAsDeck(file, importedName(file) || t("slidesApp.untitled"), ownerRequest(owner), (deckId) => setSending((all) => all.map((one) => (one.key === key ? { ...one, deckId } : one))));
          await onSent();
        } catch (error) {
          toast.error(t("slidesApp.drop.failed", { name: file.name, error: error instanceof Error ? error.message : String(error) }));
        }
        setSending((all) => all.filter((one) => one.key !== key));
      });
    }
  };

  const onDrag = useEffectEvent((event: DragEvent) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    // A dialog's file field takes files itself.
    if (event.target instanceof HTMLInputElement && event.target.type === "file") return;
    // Never the browser's own: it would open the file in the page's place.
    event.preventDefault();
    if (paused) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
    if (event.type === "drop") {
      setOver(false);
      void take(event.dataTransfer);
    } else setOver(true);
  });
  // Out of the window, not from one part of the page to another.
  const onLeave = useEffectEvent((event: DragEvent) => {
    if (!event.relatedTarget) setOver(false);
  });
  useEffect(() => {
    const drag = (event: DragEvent) => onDrag(event);
    const leave = (event: DragEvent) => onLeave(event);
    for (const type of ["dragenter", "dragover", "drop"] as const) window.addEventListener(type, drag);
    window.addEventListener("dragleave", leave);
    return () => {
      for (const type of ["dragenter", "dragover", "drop"] as const) window.removeEventListener(type, drag);
      window.removeEventListener("dragleave", leave);
    };
  }, []);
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
    cover: over ? (
      <div className="pointer-events-none absolute inset-0 z-40 bg-background/95 p-4" data-testid="drop-cover">
        <div className="flex size-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-primary/5 p-6 text-center">
          <FileUp className="size-10 text-primary" />
          <p className="text-lg font-semibold">{t("slidesApp.drop.title")}</p>
          <p className="text-muted-foreground">{ownerName ? t("slidesApp.drop.forOwner", { name: ownerName }) : t("slidesApp.drop.forMe")}</p>
          <p className="text-sm text-muted-foreground">{t("slidesApp.drop.kinds")}</p>
        </div>
      </div>
    ) : null,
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
