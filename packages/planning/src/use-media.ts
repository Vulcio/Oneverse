import { MEDIA_PAGE, type ApiClient, type MediaItem, type MediaLibrary, type MediaQuery } from "@oneverse/core";
import { useCallback, useEffect, useRef, useState } from "react";

/** One of the places Media is kept, as a menu names it: "me", "team:…", "organization:…"; "all" is every one they see. */
export const mediaPlace = ({ scope, id }: Pick<MediaLibrary, "scope" | "id">) => (scope === "USER" ? "me" : `${scope === "TEAM" ? "team" : "organization"}:${id}`);
export function placeQuery(place: string): Pick<MediaQuery, "all" | "teamId" | "organizationId"> {
  const [kind, id] = place.split(":");
  return place === "all" ? { all: true } : kind === "team" ? { teamId: id } : kind === "organization" ? { organizationId: id } : {};
}

/** What Media answers to a question, a page after the other; asked again when the question changes, a moment after the last letter typed. */
export function useMedia(api: ApiClient, query: Omit<MediaQuery, "page">) {
  const [found, setFound] = useState<{ asked: string; items: MediaItem[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const asked = JSON.stringify(query);
  const now = useRef(asked);
  now.current = asked;
  const failed = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  const typed = useRef(query.q);
  useEffect(() => {
    let live = true;
    const wait = typed.current === query.q ? 0 : 250;
    typed.current = query.q;
    const timer = setTimeout(() => {
      api.listMedia(query).then(
        ({ items, total }) => {
          if (!live) return;
          setFound({ asked, items, total });
          setError(null);
        },
        (err: unknown) => live && failed(err),
      );
    }, wait);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, asked, again]);

  const items = found?.items ?? null;
  const [adding, setAdding] = useState(false);
  const more = async () => {
    if (!found || adding) return;
    setAdding(true);
    try {
      const next = await api.listMedia({ ...query, page: Math.floor(found.items.length / MEDIA_PAGE) + 1 });
      if (now.current !== found.asked) return;
      const there = new Set(found.items.map((one) => one.id));
      setFound({ asked, items: [...found.items, ...next.items.filter((one) => !there.has(one.id))], total: next.total });
    } catch (err) {
      failed(err);
    } finally {
      setAdding(false);
    }
  };
  return {
    items,
    total: found?.total ?? 0,
    error,
    hasMore: !!found && found.items.length < found.total,
    adding,
    more,
    reload: useCallback(() => setAgain((count) => count + 1), []),
    /** Changed here without asking for all of it again; null takes it out. */
    replace: (id: string, item: MediaItem | null) => setFound((was) => was && { ...was, total: was.total - (item ? 0 : 1), items: was.items.flatMap((one) => (one.id === id ? (item ?? []) : one)) }),
  };
}
