import { FileCheck2, FileUp } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { droppedFiles } from "@oneverse/ui/lib/dropped-files";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { cn } from "@oneverse/ui/lib/utils";
import { ownerRequest, useOwnerChoices } from "#/components/deck-actions";
import { IMPORT_ACCEPT, importAsDeck, importedName, isImportable, useNotTaken } from "#/lib/import-file";

/** How many of the files chosen are named. */
const LISTED = 5;

/**
 * Presentations made from files (issue #876), dropped on the dialog or picked
 * by pressing its drop zone. One is sent from here, then `onImported` shows
 * it; several are handed on with `onSeveral`, to be sent from the list.
 */
export function ImportDialog({ owner: first, onImported, onSeveral, onClose }: { /** Whose they are to begin with: "" is oneself, else `team:<id>` or `organization:<id>`. */ owner: string; /** `waited`: false when the dialog was closed before it was sent. */ onImported: (deckId: string, waited: boolean) => void; onSeveral: (files: File[], owner: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const notTaken = useNotTaken();
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("");
  const [owner, setOwner] = useState(first);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choices = useOwnerChoices(true);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const choose = (chosen: File[]) => {
    if (!chosen.length || busy) return;
    const taken = chosen.filter(isImportable);
    setError(notTaken(chosen));
    if (taken.length) setFiles(taken);
  };
  const drag = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    // Not the page's behind it.
    event.stopPropagation();
    if (event.type === "drop") {
      setOver(false);
      void droppedFiles(event.dataTransfer).then(choose);
    } else {
      event.dataTransfer.dropEffect = "copy";
      setOver(true);
    }
  };
  const one = files.length === 1 ? files[0]! : null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!files.length) return;
    if (!one) return onSeveral(files, owner);
    setBusy(true);
    setError(null);
    try {
      const deckId = await importAsDeck(one, name.trim() || importedName(one) || t("slidesApp.untitled"), ownerRequest(owner));
      onImported(deckId, open.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onDragEnter={drag}
        onDragOver={drag}
        onDrop={drag}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
        }}
        data-testid="import-dialog"
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t("slidesApp.importFile")}</DialogTitle>
            <DialogDescription>{t("slidesApp.drop.dialogHint")}</DialogDescription>
          </DialogHeader>
          <label
            className={cn(
              "flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring hover:border-primary hover:bg-primary/5",
              over && "border-primary bg-primary/10",
              busy && "pointer-events-none opacity-60",
            )}
            data-testid="import-drop-zone"
          >
            <input
              type="file"
              multiple
              accept={IMPORT_ACCEPT}
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                choose([...(event.target.files ?? [])]);
                // The same file can be picked again.
                event.target.value = "";
              }}
              data-testid="new-deck-file"
            />
            {files.length ? <FileCheck2 className="size-9 text-primary" /> : <FileUp className="size-9 text-primary" />}
            {files.length ? (
              <>
                <ul className="w-full text-sm font-medium" data-testid="import-chosen">
                  {files.slice(0, LISTED).map((file, at) => (
                    <li key={at} className="break-words">
                      {file.name} <span className="font-normal whitespace-nowrap text-muted-foreground">{formatBytes(file.size)}</span>
                    </li>
                  ))}
                  {files.length > LISTED ? <li>{t("slidesApp.drop.more", { count: files.length - LISTED })}</li> : null}
                </ul>
                <span className="text-sm text-muted-foreground">{t("slidesApp.drop.another")}</span>
              </>
            ) : (
              <>
                <span className="font-medium">{t("slidesApp.drop.here")}</span>
                <span className="text-sm text-muted-foreground">{t("slidesApp.drop.kindsShort")}</span>
              </>
            )}
          </label>
          {files.length > 1 ? null : (
            <Field>
              <FieldLabel htmlFor="deck-name">{t("slidesApp.name")}</FieldLabel>
              <Input id="deck-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={(one && importedName(one)) || t("slidesApp.untitled")} maxLength={200} disabled={busy} data-testid="new-deck-name" />
            </Field>
          )}
          {choices?.length ? (
            <Field>
              <FieldLabel htmlFor="deck-owner">{t("slidesApp.owner")}</FieldLabel>
              <NativeSelect id="deck-owner" value={owner} onChange={(event) => setOwner(event.target.value)} disabled={busy} data-testid="new-deck-owner">
                <option value="">{t("slidesApp.mine")}</option>
                {choices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button type="submit" disabled={busy || !files.length || !choices} data-testid="new-deck-create">
              {busy ? <Spinner /> : null}
              {busy ? t("slidesApp.drop.sending") : files.length > 1 ? t("slidesApp.drop.importSeveral", { count: files.length }) : t("slidesApp.drop.import")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
