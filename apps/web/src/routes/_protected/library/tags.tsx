import { tagLabel, tagMatchesQuery, tagPickerGroups, type LocaleValue } from "@oneverse/core";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@oneverse/ui/components/card";
import { Empty } from "@oneverse/ui/components/empty";
import { Input } from "@oneverse/ui/components/input";
import { cn } from "@oneverse/ui/lib/utils";
import { apiClient } from "#/lib/api-client";

/**
 * Library > Tags (issue #1021): the tags on the songs you can see, grouped as
 * the tag picker groups them (themes by group, seasons, occasions, genres…),
 * each with how many songs; one opens the songs list filtered by it.
 */
export const Route = createFileRoute("/_protected/library/tags")({
  loader: async () => {
    const [tags, counts] = await Promise.all([apiClient.listTags(), apiClient.tagCounts()]);
    return { tags, counts: new Map(counts.map((count) => [count.tagId, count.songCount])) };
  },
  component: TagsPage,
});

const MOST_USED = 10;

function TagsPage() {
  const { t, i18n } = useTranslation();
  const { tags, counts } = Route.useLoaderData();
  const locale = i18n.language as LocaleValue;
  const [query, setQuery] = useState("");
  const [showUnused, setShowUnused] = useState(false);
  const used = useMemo(() => tags.filter((tag) => counts.has(tag.id)), [tags, counts]);

  const groups = useMemo(() => {
    const shown = (showUnused ? tags : used).filter((tag) => tagMatchesQuery(tag, query));
    // A retired tag only while songs still have it.
    return tagPickerGroups(shown, locale, used.map((tag) => tag.id));
  }, [tags, used, showUnused, query, locale]);
  const mostUsed = useMemo(() => [...used].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)).slice(0, MOST_USED), [used, counts]);

  const chip = (tag: (typeof tags)[number], big = false) => {
    const count = counts.get(tag.id) ?? 0;
    return (
      <li key={tag.id}>
        <Link
          to="/library/songs"
          search={{ tagId: tag.id }}
          className={cn(
            "group inline-flex items-center gap-2 rounded-full border bg-background py-1 pr-1 pl-3 text-sm transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            big && "py-1.5 pl-4 text-base font-medium",
            count === 0 && "border-dashed text-muted-foreground",
          )}
        >
          <span className="group-hover:text-primary">{tagLabel(tag, locale)}</span>
          <span className={cn("min-w-6 rounded-full bg-muted px-2 py-0.5 text-center text-xs tabular-nums text-muted-foreground", big && "text-sm")}>{count}</span>
        </Link>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("library.tags.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("library.tags.intro")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("library.tags.search")} aria-label={t("library.tags.search")} className="pl-9" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showUnused} onChange={(event) => setShowUnused(event.target.checked)} className="size-4 accent-primary" />
          {t("library.tags.showUnused")}
        </label>
        <span className="text-sm text-muted-foreground sm:ml-auto" data-testid="tag-count">
          {t("library.tags.count", { count: used.length })}
        </span>
      </div>
      {mostUsed.length > 0 && !query.trim() ? (
        <section className="flex flex-col gap-3" data-testid="tags-most-used">
          <h2 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">{t("library.tags.mostUsed")}</h2>
          <ul className="flex flex-wrap gap-2">{mostUsed.map((tag) => chip(tag, true))}</ul>
        </section>
      ) : null}
      {groups.length === 0 ? (
        <Card>
          <Empty>{query.trim() ? t("library.tags.noMatch") : t("library.tags.none")}</Empty>
        </Card>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(19rem,1fr))] gap-4" data-testid="tag-groups">
          {groups.map((group) => {
            // "Theme · God": the category small, the group as the title.
            const [category, name] = group.label.includes(" · ") ? group.label.split(" · ") : [null, group.label];
            return (
              <Card key={group.key} className="gap-3 p-4" data-testid="tag-group">
                <div>
                  {category ? <p className="text-xs text-muted-foreground">{category}</p> : null}
                  <h2 className="font-semibold">{name}</h2>
                </div>
                <ul className="flex flex-wrap gap-2">{group.tags.map((tag) => chip(tag))}</ul>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
