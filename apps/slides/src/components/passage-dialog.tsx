import { deckPassagePieces, type DeckPassageCut, type DeckPassagePiece, type ImportedBible, type SetItemPassage, type YouVersionBible } from "@oneverse/core";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { apiClient } from "#/lib/api-client";

/** A version to read from: a Bible imported on the server, or one of YouVersion's in the reader's language. */
interface Version {
  key: string;
  label: string;
  bible: { bibleId: string } | { youversionId: number };
}

/** How the passage is cut: a number of verses a slide, or as many whole verses as fill one. */
const SPLITS = ["1", "2", "3", "fill"] as const;
type Split = (typeof SPLITS)[number];

/** A passage read and cut, ready to go in the deck. */
export interface PassageInserted {
  bible: { bibleId: string } | { youversionId: number };
  passage: SetItemPassage;
  lines: number;
  pieces: DeckPassagePiece[];
  numbers: DeckPassageCut["numbers"];
  /** Its reference shown under its verses on each slide. */
  label: boolean;
}

/**
 * A Bible passage put in the deck (issue #648): a version and a reference
 * as people write it ("John 3:16-18"), cut into slides as a screen template
 * cuts a passage - a verse a slide, a few, or as many as fill one - each
 * slide holding only the reference of what it shows. Its verses are read
 * from the Bible whenever the deck is, never kept in it.
 */
export function PassageDialog({ deckId, open, onOpenChange, onInsert }: { deckId: string; open: boolean; onOpenChange: (open: boolean) => void; onInsert: (inserted: PassageInserted) => void }) {
  const { t, i18n } = useTranslation();
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [versionKey, setVersionKey] = useState("");
  const [reference, setReference] = useState("");
  const [split, setSplit] = useState<Split>("1");
  const [numbers, setNumbers] = useState<DeckPassageCut["numbers"]>("several");
  const [label, setLabel] = useState(true);
  const [read, setRead] = useState<{ key: string; asked: string; passage: SetItemPassage } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const language = i18n.language.split("-")[0] || "en";
    void Promise.all([
      apiClient.listBibles().catch((): ImportedBible[] => []),
      apiClient.getScriptureProviders().then(
        (providers) => (providers.youversion ? apiClient.getYouVersionBibles(language).catch((): YouVersionBible[] => []) : []),
        (): YouVersionBible[] => [],
      ),
    ]).then(([imported, youversion]) => {
      const listed: Version[] = [
        ...imported.map((bible) => ({ key: `bible:${bible.id}`, label: bible.abbreviation ? `${bible.name} (${bible.abbreviation})` : bible.name, bible: { bibleId: bible.id } })),
        ...youversion.map((bible) => ({ key: `youversion:${bible.id}`, label: `${bible.title} (${bible.abbreviation}) · YouVersion`, bible: { youversionId: bible.id } })),
      ];
      setVersions(listed);
      setVersionKey((current) => current || (listed[0]?.key ?? ""));
    });
    // Once: the versions don't change while it's open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const version = versions?.find((one) => one.key === versionKey);
  const cut: DeckPassageCut = useMemo(
    () => ({ split: split === "fill" ? "fill" : "verses", versesPerSlide: split === "fill" ? 1 : Number(split), lines: null, lineLength: 44, verseLines: false, sentences: true, numbers }),
    [split, numbers],
  );
  // Read for this version and these words: cut again as the choices change, without asking again.
  const current = read && read.key === versionKey && read.asked === reference.trim() ? read.passage : null;
  const cutUp = useMemo(() => (current ? deckPassagePieces(current, cut) : null), [current, cut]);

  const readPassage = async () => {
    const asked = reference.trim();
    if (!version || !asked) return;
    setBusy(true);
    setError(null);
    try {
      const passage = await apiClient.readDeckPassage(deckId, { ...version.bible, reference: asked });
      setRead({ key: version.key, asked, passage });
      if (passage.chapters.length === 0) setError(t("slidesApp.passageNoVerses"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const insert = () => {
    if (!version || !current || !cutUp || cutUp.pieces.length === 0) return;
    onInsert({ bible: version.bible, passage: current, lines: cutUp.lines, pieces: cutUp.pieces, numbers, label });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="passage-dialog">
        <DialogHeader>
          <DialogTitle>{t("slidesApp.passage")}</DialogTitle>
          <DialogDescription>{t("slidesApp.passageHelp")}</DialogDescription>
        </DialogHeader>
        {versions?.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="passage-no-bibles">
            {t("slidesApp.passageNoBibles")}
          </p>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (current) insert();
              else void readPassage();
            }}
          >
            <label className="flex flex-col gap-1.5 text-sm">
              {t("slidesApp.passageVersion")}
              <NativeSelect value={versionKey} disabled={!versions} onChange={(event) => setVersionKey(event.target.value)} data-testid="passage-version">
                {versions?.map((one) => (
                  <option key={one.key} value={one.key}>
                    {one.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              {t("slidesApp.passageReference")}
              <span className="flex gap-2">
                <Input value={reference} placeholder={t("slidesApp.passagePlaceholder")} onChange={(event) => setReference(event.target.value)} data-testid="passage-reference-input" />
                <Button type="button" variant="outline" disabled={busy || !version || !reference.trim()} onClick={() => void readPassage()} data-testid="passage-read">
                  {busy ? <Spinner /> : null}
                  {t("slidesApp.passageRead")}
                </Button>
              </span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-sm">
                {t("slidesApp.passageSplit")}
                <NativeSelect value={split} onChange={(event) => setSplit(event.target.value as Split)} data-testid="passage-split">
                  {SPLITS.map((one) => (
                    <option key={one} value={one}>
                      {one === "fill" ? t("slidesApp.passageFill") : t("slidesApp.passageVerses", { count: Number(one) })}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className="flex flex-col gap-1.5 text-sm">
                {t("slidesApp.passageNumbers")}
                <NativeSelect value={numbers} onChange={(event) => setNumbers(event.target.value as DeckPassageCut["numbers"])} data-testid="passage-numbers">
                  <option value="several">{t("slidesApp.passageNumbersSeveral")}</option>
                  <option value="always">{t("slidesApp.passageNumbersAlways")}</option>
                  <option value="never">{t("slidesApp.passageNumbersNever")}</option>
                </NativeSelect>
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={label} onChange={(event) => setLabel(event.target.checked)} data-testid="passage-label" />
              {t("slidesApp.passageLabel")}
            </label>
            {current && cutUp && cutUp.pieces.length > 0 ? (
              <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3 text-sm" data-testid="passage-preview">
                <span className="font-medium">
                  {current.reference}
                  {current.bible ? ` · ${current.bible.abbreviation ?? current.bible.name}` : ""}
                </span>
                <span className="text-muted-foreground" data-testid="passage-count">
                  {t("slidesApp.passageSlides", { count: cutUp.pieces.length })}
                </span>
                {!current.projection ? (
                  <span className="text-amber-700 dark:text-amber-400" data-testid="passage-not-projected">
                    {t("slidesApp.passageNotProjected")}
                  </span>
                ) : null}
              </div>
            ) : null}
            {error ? (
              <p className="text-sm text-destructive" role="alert" data-testid="passage-error">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={!current || !cutUp || cutUp.pieces.length === 0} data-testid="passage-insert">
                {cutUp && cutUp.pieces.length > 0 ? t("slidesApp.passageInsert", { count: cutUp.pieces.length }) : t("slidesApp.passageInsertNone")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
