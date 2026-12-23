import { createFileRoute } from "@tanstack/react-router";
import { EmailCard, PasskeysCard, PasswordCard } from "@oneverse/app/components/account-cards";
import { ArchivesCard } from "@oneverse/app/components/archives-card";
import { ConnectedAppsCard } from "@oneverse/app/components/connected-apps-card";
import { AwaitingApprovalCard } from "@oneverse/app/components/awaiting-approval";
import { SettingsPage, settingsSection } from "@oneverse/app/components/settings-page";
import { NotificationSettingsCard } from "@oneverse/planning/components/notification-settings-card";
import { NotificationsSummaryCard } from "@oneverse/planning/components/settings-summaries";
import { apiClient } from "#/lib/api-client";

/**
 * One's settings at Oneverse (issues #303, #540): the account - with its
 * email, password, passkeys and connected AI apps (issue #751),
 * Oneverse's - and notifications; each app's
 * own open in that app. Backups (issue #849) hold what one has in every app, so they're here. Waiting for an organisation's approval (issue
 * #533), where it stands comes first.
 */
export const Route = createFileRoute("/_protected/settings/$section")({
  loader: () => apiClient.getMe(),
  component: SettingsRoute,
});

function SettingsRoute() {
  const profile = Route.useLoaderData();
  const { section } = Route.useParams();
  const waiting = !!profile.awaitingApproval;
  return (
    <SettingsPage
      api={apiClient}
      profile={profile}
      section={waiting ? "account" : settingsSection(section)}
      apps={{}}
      before={waiting ? <AwaitingApprovalCard api={apiClient} profile={profile} /> : null}
      signIn={
        <>
          <EmailCard email={profile.email} />
          <PasswordCard />
          <PasskeysCard />
          {waiting ? null : <ConnectedAppsCard api={apiClient} />}
        </>
      }
      notifications={<NotificationSettingsCard />}
      backups={<ArchivesCard api={apiClient} owner={{ scope: "user" }} />}
      summaries={waiting ? null : <NotificationsSummaryCard href="/settings/notifications" />}
    />
  );
}
