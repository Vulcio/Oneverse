import { useRouterState, Link } from "@tanstack/react-router";
import { CalendarDays, HandHelping, House, Images, ShieldCheck, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NotificationBell } from "@oneverse/planning/components/notification-bell";
import { authClient } from "@oneverse/app/auth-client";
import { AppFrame } from "@oneverse/app/components/app-frame";
import type { RailItem } from "@oneverse/app/components/app-rail";
import type { AppSession } from "@oneverse/app/session";
import { apiClient } from "#/lib/api-client";

/** Oneverse's pages in the apps' frame (issue #855): home (issue #538), one's calendar and teams (issue #550), Media (issue #910), the songs asked for, and Admin for global admins (issue #850). */
export function OneverseFrame({ session, children }: { session: AppSession; children: ReactNode }) {
  const { t } = useTranslation();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const under = (...paths: string[]) => paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  // Waiting for their organisation's approval (issue #533): only their settings, nothing to be told of here yet.
  const waiting = !!session.awaitingApproval;
  const items: RailItem[] = [
    { id: "home", label: t("hub.title"), icon: <House />, active: pathname === "/", element: <Link to="/" data-testid="home-link" /> },
    { id: "calendar", label: t("monthCalendar.title"), icon: <CalendarDays />, active: under("/calendar", "/events", "/series", "/sets"), path: "/calendar", element: <Link to="/calendar" data-testid="calendar-link" /> },
    { id: "teams", label: t("nav.teams"), icon: <UsersRound />, active: under("/teams"), path: "/teams", element: <Link to="/teams" data-testid="teams-link" /> },
    { id: "media", label: t("media.title"), icon: <Images />, active: under("/media"), path: "/media", element: <Link to="/media" data-testid="media-link" /> },
    { id: "requests", label: t("requests.title"), icon: <HandHelping />, active: under("/requests"), path: "/requests", element: <Link to="/requests" data-testid="requests-link" /> },
    ...(session.isGlobalAdmin ? [{ id: "admin", label: t("nav.admin"), icon: <ShieldCheck />, active: under("/admin"), element: <Link to="/admin" data-testid="admin-link" />, apart: true }] : []),
  ];
  return (
    <AppFrame
      app="oneverse"
      api={apiClient}
      session={session}
      items={waiting ? [] : items}
      alone={waiting}
      home="/"
      actions={waiting ? null : <NotificationBell />}
      account={{
        settings: <Link to="/settings/$section" params={{ section: "account" }} />,
        docs: "getting-started",
        theme: true,
        onSignOut: () => {
          void authClient.signOut().then(() => {
            window.location.href = "/sign-in";
          });
        },
      }}
    >
      {children}
    </AppFrame>
  );
}
