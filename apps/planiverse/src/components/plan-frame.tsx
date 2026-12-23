import { Link, useRouterState } from "@tanstack/react-router";
import { Building2, CalendarDays, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NotificationBell } from "@oneverse/planning/components/notification-bell";
import { AppFrame } from "@oneverse/app/components/app-frame";
import type { RailItem } from "@oneverse/app/components/app-rail";
import type { AppSession } from "@oneverse/app/session";
import { apiClient } from "#/lib/api-client";

/** Plan's pages (issue #241) in the apps' frame (issue #855): the calendar, teams, organisations. */
export function PlanFrame({ session, children }: { session: AppSession; children: ReactNode }) {
  const { t } = useTranslation();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const under = (...paths: string[]) => paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const items: RailItem[] = [
    { id: "calendar", label: t("nav.calendar"), icon: <CalendarDays />, active: under("/calendar", "/events", "/series"), path: "/calendar", element: <Link to="/calendar" data-testid="nav-calendar" /> },
    { id: "teams", label: t("nav.teams"), icon: <UsersRound />, active: under("/teams"), path: "/teams", element: <Link to="/teams" data-testid="nav-teams" /> },
    { id: "organizations", label: t("nav.organizations"), icon: <Building2 />, active: under("/organizations"), path: "/organizations", element: <Link to="/organizations" data-testid="nav-organizations" /> },
  ];
  return (
    <AppFrame
      app="plan"
      api={apiClient}
      session={session}
      items={items}
      home="/calendar"
      // Its notifications (issue #242): the same as Songverse's bell.
      actions={<NotificationBell />}
      account={{
        settings: <Link to="/settings/$section" params={{ section: "account" }} />,
        docs: "plan",
        theme: true,
        // This app's session, then Oneverse's (issue #303).
        onSignOut: () => (window.location.href = "/auth/sign-out"),
      }}
    >
      {children}
    </AppFrame>
  );
}
