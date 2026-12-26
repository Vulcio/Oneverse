import { createFileRoute } from "@tanstack/react-router";
import { Plane } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarFeedCard } from "@oneverse/planning/components/calendar-feed-card";
import { MyMonthCalendar, monthOrNow } from "@oneverse/planning/components/month-calendar";
import { MyAwayDays } from "@oneverse/planning/components/my-away-days";
import { Button } from "@oneverse/ui/components/button";

/**
 * One's calendar in Oneverse (issue #632): the month, a chip per date of
 * one's teams with one's answer on it, and the day picked to answer; under
 * it, one's days away and calendar link (issue #948). Oneverse is "me"
 * (issue #633): events are made and changed in Plan.
 */
export const Route = createFileRoute("/_protected/calendar")({
  validateSearch: (search: Record<string, unknown>): { month?: string } => ({
    month: typeof search.month === "string" && /^\d{4}-\d{2}$/.test(search.month) ? search.month : undefined,
  }),
  component: function Page() {
    const { t } = useTranslation();
    const { month } = Route.useSearch();
    const navigate = Route.useNavigate();
    // Days away changed: the month's answers follow.
    const [changed, setChanged] = useState(0);
    return (
      <div className="flex flex-col gap-6" data-testid="calendar-page">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold">{t("monthCalendar.title")}</h1>
            <p className="text-sm text-muted-foreground">{t("monthCalendar.description")}</p>
          </div>
          <Button variant="outline" size="sm" render={<a href="#away" />} data-testid="calendar-away">
            <Plane />
            {t("teamCalendar.awayTitle")}
          </Button>
        </div>
        <MyMonthCalendar month={monthOrNow(month)} onMonth={(next) => void navigate({ search: { month: next }, replace: true })} changed={changed} />
        <div id="away" className="grid scroll-mt-20 grid-cols-1 items-start gap-6 @3xl:grid-cols-2">
          <MyAwayDays onChanged={() => setChanged((count) => count + 1)} />
          <CalendarFeedCard />
        </div>
      </div>
    );
  },
});
