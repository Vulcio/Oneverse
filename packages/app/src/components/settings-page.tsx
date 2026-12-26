import type { ApiClient, UserProfile } from "@oneverse/core";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import type { ThemeChoice } from "../theme";
import { LanguageCard, ProfileCard } from "./account-cards";
import { MySongverseCard } from "./my-songverse";
import { settingsApp, SettingsShell, useSettingsSections, type SettingsItem, type SettingsSectionKey } from "./settings-shell";

export const SETTINGS_SECTIONS: readonly SettingsSectionKey[] = ["account", "notifications", "calendar", "backups", "songverse"];

/** A route's `$section` as a section, else Account; "plan" is where Calendar and availability was before (issue #948). */
export function settingsSection(value: string): SettingsSectionKey {
  if (value === "plan") return "calendar";
  return (SETTINGS_SECTIONS as readonly string[]).includes(value) ? (value as SettingsSectionKey) : "account";
}

/**
 * One's Settings (issue #540), the same page in every app: the account
 * (profile, language and appearance, sign-in, and summaries of the rest)
 * notifications, and the calendar with one's availability in every app, backups at Oneverse, then each app's own - those this app
 * has (`apps`) shown here, the others opening in their app. Each app gives
 * what's its own: how one signs in from it, its planning parts, its
 * settings.
 */
export function SettingsPage({
  api,
  profile,
  section,
  apps,
  signIn,
  notifications,
  calendar,
  backups,
  summaries,
  before,
  applyTheme,
}: {
  api: ApiClient;
  profile: UserProfile;
  section: SettingsSectionKey;
  /** This app's own sections. */
  apps: Partial<Record<"songverse", ReactNode>>;
  /** Email, password and passkeys: Oneverse's, a link to them elsewhere. */
  signIn: ReactNode;
  notifications: ReactNode;
  /** One's days away, first day of the week and calendar link (issue #948). */
  calendar: ReactNode;
  /** One's backups (issue #849): Oneverse's, a link to them elsewhere. */
  backups?: ReactNode;
  /** Notifications' and availability's, on Account. */
  summaries?: ReactNode;
  /** Above Account: Oneverse's where an organisation's approval stands (issue #533). */
  before?: ReactNode;
  applyTheme?: (choice: ThemeChoice) => void;
}) {
  const items = useSettingsSections(api, [...(Object.keys(apps) as SettingsSectionKey[]), ...(backups ? (["backups"] as const) : [])]);
  return (
    <SettingsShell items={items} current={section}>
      {section === "account" ? (
        <>
          {before}
          <div className="grid grid-cols-1 items-start gap-6 @3xl:grid-cols-2" data-testid="settings-account">
            <div className="flex flex-col gap-6">
              <ProfileCard api={api} profile={profile} />
              <LanguageCard api={api} locale={profile.locale} theme={profile.theme} applyTheme={applyTheme} />
            </div>
            <div className="flex flex-col gap-6">
              {signIn}
              {/* A Songverse of one's own (issue #622). */}
              <MySongverseCard api={api} profile={profile} />
              {summaries}
            </div>
          </div>
        </>
      ) : section === "notifications" ? (
        notifications
      ) : section === "calendar" ? (
        calendar
      ) : (
        ((section === "backups" ? backups : apps[section]) ?? <Elsewhere item={items.find((item) => item.key === section)} />)
      )}
    </SettingsShell>
  );
}

/** Another app's settings, asked for here: where they are. */
function Elsewhere({ item }: { item?: SettingsItem }) {
  const { t } = useTranslation();
  if (!item) return null;
  const app = settingsApp(t, item);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("settings.elsewhere", { app })}</CardTitle>
      </CardHeader>
      <CardContent>
        <Button variant="outline" render={<a href={item.href} />}>
          {t("settings.openApp", { app })}
        </Button>
      </CardContent>
    </Card>
  );
}
