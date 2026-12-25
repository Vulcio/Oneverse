import type { MediaCollectionChanges, SetlistDetail } from "@oneverse/core";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { usePlanning } from "../host";
import { MediaThumb } from "./media-thumb";

/** What changed in the collection a set's item was made from (issue #910); null when nothing did, or it can't be read now. `version`: asked again when it changes. */
export function useCollectionChanges(setId: string, itemId: string, asks: boolean, version?: unknown) {
  const { api } = usePlanning();
  const [changes, setChanges] = useState<MediaCollectionChanges | null>(null);
  useEffect(() => {
    setChanges(null);
    if (!asks) return;
    let live = true;
    api.getSetMediaCollectionChanges(setId, itemId).then(
      (found) => live && setChanges(found.changes),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [api, setId, itemId, asks, version]);
  return changes;
}

/** Those changes offered: taken into the set, or left. The set never changes by itself. */
export function CollectionChangesNotice({ setId, itemId, changes, onChanged }: { setId: string; itemId: string; changes: MediaCollectionChanges; onChanged: (set: SetlistDetail) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const follow = async (take: boolean) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await api.followSetMediaCollection(setId, itemId, { take }));
    } catch (err) {
      setError(t("media.failed", { reason: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };
  const { added, removed, reordered } = changes;
  const what = [...(added.length ? [t("media.collections.changes.added", { count: added.length })] : []), ...(removed.length ? [t("media.collections.changes.removed", { count: removed.length })] : []), ...(reordered ? [t("media.collections.changes.reordered")] : [])];
  return (
    <section aria-label={t("media.collections.changes.title", { name: changes.name })} className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3" data-testid="collection-changes">
      <div className="flex flex-wrap items-center gap-3">
        <RefreshCw className="size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="text-sm font-semibold">{t("media.collections.changes.title", { name: changes.name })}</h3>
          <p className="text-sm text-muted-foreground">
            {what.join(" ")} {t("media.collections.changes.kept")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void follow(false)} data-testid="collection-leave">
            {t("media.collections.changes.leave")}
          </Button>
          <Button type="button" size="sm" disabled={busy} onClick={() => void follow(true)} data-testid="collection-take">
            {t("media.collections.changes.take")}
          </Button>
        </div>
      </div>
      {added.length ? (
        <ul className="grid max-h-48 grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3 overflow-y-auto" aria-label={t("media.collections.changes.new")}>
          {added.map((item) => (
            <li key={item.id} className="flex min-w-0 flex-col gap-1">
              <MediaThumb item={item} />
              <span className="truncate text-xs">{item.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </section>
  );
}
