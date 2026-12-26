import { createFileRoute } from "@tanstack/react-router";
import { OneverseAccountCard, WeekStartCard } from "@oneverse/app/components/account-cards";
import { SettingsPage, settingsSection } from "@oneverse/app/components/settings-page";
import { NotificationSettingsCard } from "@oneverse/planning/components/notification-settings-card";
import { AvailabilitySummaryCard, NotificationsSummaryCard } from "@oneverse/planning/components/settings-summaries";
import { CalendarSettings } from "@oneverse/planning/pages/calendar-settings";
import { apiClient } from "#/lib/api-client";

/** One's settings, in Plan (issue #540): the account's, notifications, one's calendar and availability. */
export const Route = createFileRoute("/_protected/settings/$section")({
  loader: () => apiClient.getMe(),
  component: SettingsRoute,
});

function SettingsRoute() {
  const profile = Route.useLoaderData();
  const { section } = Route.useParams();
  return (
    <SettingsPage
      api={apiClient}
      profile={profile}
      section={settingsSection(section)}
      apps={{}}
      signIn={<OneverseAccountCard email={profile.email} />}
      notifications={<NotificationSettingsCard />}
      calendar={<CalendarSettings weekStart={<WeekStartCard api={apiClient} weekStartsOn={profile.weekStartsOn} />} />}
      summaries={
        <>
          <NotificationsSummaryCard href="/settings/notifications" />
          <AvailabilitySummaryCard href="/settings/calendar" />
        </>
      }
    />
  );
}
