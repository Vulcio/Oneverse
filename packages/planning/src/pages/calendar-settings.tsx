import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CalendarFeedCard } from "../components/calendar-feed-card";
import { MyAwayDays } from "../components/my-away-days";

/**
 * Settings' Calendar and availability (issues #540, #948), the same in every
 * app since it's one's own: the days away, then the calendar - its first day
 * of the week (`weekStart`, the app's card) and one's calendar link.
 */
export function CalendarSettings({ weekStart }: { weekStart: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-1 items-start gap-6 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-testid="calendar-settings">
      <MyAwayDays title={t("settings.availability")} description={t("settings.availabilityDescription")} />
      <div className="flex flex-col gap-6">
        {weekStart}
        <CalendarFeedCard />
      </div>
    </div>
  );
}
