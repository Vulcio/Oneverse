import { PAST_SET_DAYS, setListing, type SetlistSummary } from "@oneverse/core";
import type { ColumnDef } from "@tanstack/react-table";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card } from "@oneverse/ui/components/card";
import { DataTable } from "@oneverse/ui/components/data-table";
import { RowMenu, menuRow } from "@oneverse/ui/components/row-menu";
import { useSetMenu } from "#/components/row-menus";
import { apiClient } from "#/lib/api-client";
import { formatSetDate, setOwnerLabel, setlistTitle } from "#/lib/setlists";
import { Empty } from "@oneverse/ui/components/empty";

export const Route = createFileRoute("/_protected/sets/")({
  loader: () => apiClient.listSetlists(),
  component: SetsIndex,
});

function SetsIndex() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const menu = useSetMenu();
  const all = Route.useLoaderData();
  // Sets whose date is over (issues #235, #642): under Past for a while, then in the Archive; an event's you didn't take part in go.
  const setlists = all.filter((set) => setListing(set) === "sidebar" || setListing(set) === "list");
  const latestFirst = (a: SetlistSummary, b: SetlistSummary) => (b.eventDate ?? "").localeCompare(a.eventDate ?? "");
  const past = all.filter((set) => setListing(set) === "past").sort(latestFirst);
  const archive = all.filter((set) => setListing(set) === "archive").sort(latestFirst);

  const columns = useMemo<ColumnDef<SetlistSummary>[]>(
    () => [
      {
        id: "title",
        accessorFn: (set) => setlistTitle(set, t, i18n.language),
        header: t("sets.columnSet"),
        cell: ({ row, getValue }) => (
          <span className="flex items-center gap-2 font-medium">
            {getValue<string>()}
            {row.original.isGuest ? <Badge variant="muted">{t("sets.guestBadge")}</Badge> : null}
          </span>
        ),
      },
      {
        id: "date",
        accessorFn: (set) => (set.eventDate ? formatSetDate(set.eventDate, i18n.language) : t("sets.noDate")),
        header: t("sets.columnDate"),
        cell: ({ getValue }) => <span className="text-muted-foreground">{getValue<string>()}</span>,
      },
      {
        id: "owner",
        accessorFn: (set) => setOwnerLabel(set, t),
        header: t("sets.columnOwner"),
        meta: { secondary: true },
      },
      {
        accessorKey: "itemCount",
        header: t("sets.columnSongs"),
      },
    ],
    [t, i18n.language],
  );
  const rowProps = (set: SetlistSummary) => ({ ...menuRow(set.id), "data-testid": "set-row" }) as ComponentProps<"tr">;

  return (
    <div className="flex flex-col gap-6">
      <RowMenu
        testId="set-menu"
        items={(id) => {
          const set = all.find((one) => one.id === id);
          return set ? menu.items(set) : null;
        }}
      >
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t("sets.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("sets.description")}</p>
        </div>
        <Button render={<Link to="/sets/new" />}>{t("sets.newSet")}</Button>
      </div>

      {setlists.length === 0 ? (
        <Empty variant="card">{t("sets.noSetsYet")}</Empty>
      ) : (
        <Card className="p-0">
          <DataTable
            columns={columns}
            data={setlists}
            rowProps={rowProps}
            onRowClick={(set) => void navigate({ to: "/sets/$setlistId", params: { setlistId: set.id } })}
          />
        </Card>
      )}

      {past.length > 0 ? (
        <section className="flex flex-col gap-2" aria-labelledby="sets-past" data-testid="sets-past">
          <h2 id="sets-past" className="text-sm font-semibold">
            {t("sets.past")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("sets.pastDescription", { count: PAST_SET_DAYS })}</p>
          <Card className="p-0">
            <DataTable columns={columns} data={past} rowProps={rowProps} onRowClick={(set) => void navigate({ to: "/sets/$setlistId", params: { setlistId: set.id } })} />
          </Card>
        </section>
      ) : null}

      {archive.length > 0 ? (
        <section className="flex flex-col gap-2" aria-labelledby="sets-archive" data-testid="sets-archive">
          <h2 id="sets-archive" className="text-sm font-semibold">
            {t("sets.archive")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("sets.archiveDescription")}</p>
          <Card className="p-0">
            <DataTable columns={columns} data={archive} rowProps={rowProps} onRowClick={(set) => void navigate({ to: "/sets/$setlistId", params: { setlistId: set.id } })} />
          </Card>
        </section>
      ) : null}
      </RowMenu>
      {menu.dialogs}
    </div>
  );
}
