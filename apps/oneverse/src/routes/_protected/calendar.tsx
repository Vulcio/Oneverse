import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MyMonthCalendar, monthOrNow } from "@oneverse/planning/components/month-calendar";

/**
 * One's calendar in Oneverse (issue #632): the month, a chip per date of
 * one's teams with one's answer on it, and the day picked to answer. Oneverse
 * is "me" (issue #633): events are made and changed in Plan.
 */
export const Route = createFileRoute("/_protected/calendar")({
  validateSearch: (search: Record<string, unknown>): { month?: string } => ({
    month: typeof search.month === "string" && /^\d{4}-\d{2}$/.test(search.month) ? search.month : undefined,
  }),
  component: function Page() {
    const { t } = useTranslation();
    const { month } = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <div className="flex flex-col gap-4" data-testid="calendar-page">
        <div>
          <h1 className="text-2xl font-semibold">{t("monthCalendar.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("monthCalendar.description")}</p>
        </div>
        <MyMonthCalendar month={monthOrNow(month)} onMonth={(next) => void navigate({ search: { month: next }, replace: true })} />
      </div>
    );
  },
});
