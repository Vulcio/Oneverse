import type { AppSession } from "@oneverse/app/session";
import { Link } from "@tanstack/react-router";
import { Building2, CalendarDays, HelpCircle, LogOut, UserRound, UsersRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { NotificationBell } from "@oneverse/planning/components/notification-bell";
import { AppSwitcher } from "@oneverse/app/components/app-switcher";
import { PlaniverseBrand } from "#/components/brand";
import { apiClient } from "#/lib/api-client";

/** Planiverse's header (issue #241): its name, its pages, the other apps (issue #552), and who's signed in. */
export function AppHeader({ session }: { session: AppSession }) {
  const { t, i18n } = useTranslation();
  const tab = "flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 sm:px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground";
  return (
    <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-3 sm:gap-4 sm:px-4">
        {/* The other apps right beside its name, as in every app (issue #552). */}
        <div className="flex items-center gap-1">
          <Link to="/calendar" className="flex items-center gap-2 font-semibold" aria-label="Oneverse Plan">
            <PlaniverseBrand compact />
          </Link>
          <AppSwitcher current="plan" api={apiClient} admin={session.isGlobalAdmin} />
        </div>
        <nav className="flex flex-1 items-center gap-1">
          <Link to="/calendar" className={tab} activeProps={{ className: "bg-accent text-accent-foreground" }} data-testid="nav-calendar" aria-label={t("nav.calendar")}>
            <CalendarDays className="size-4 sm:hidden" />
            <span className="hidden sm:inline">{t("nav.calendar")}</span>
          </Link>
          <Link to="/teams" className={tab} activeProps={{ className: "bg-accent text-accent-foreground" }} data-testid="nav-teams" aria-label={t("nav.teams")}>
            <UsersRound className="size-4 sm:hidden" />
            <span className="hidden sm:inline">{t("nav.teams")}</span>
          </Link>
          <Link to="/organizations" className={tab} activeProps={{ className: "bg-accent text-accent-foreground" }} data-testid="nav-organizations" aria-label={t("nav.organizations")}>
            <Building2 className="size-4 sm:hidden" />
            <span className="hidden sm:inline">{t("nav.organizations")}</span>
          </Link>
        </nav>
        {/* Its notifications (issue #242): the same as Songverse's bell. */}
        <NotificationBell />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={session.displayName} data-testid="user-menu" />}>
            <EntityAvatar name={session.displayName} color={null} avatarUrl={session.avatarUrl} size={28} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="flex flex-col">
              <span>{session.displayName}</span>
              <span className="text-xs font-normal text-muted-foreground">{session.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link to="/settings/$section" params={{ section: "account" }} />} data-testid="nav-account">
              <UserRound />
              {t("nav.account")}
            </DropdownMenuItem>
            {/* Its page in the docs (issue #242), in the reader's language. */}
            <DropdownMenuItem render={<a href={`https://docs.oneverse.top${i18n.language.startsWith("fr") ? "/fr" : ""}/plan/`} target="_blank" rel="noopener" />}>
              <HelpCircle />
              {t("nav.help")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                // This app's session, then Oneverse's (issue #303).
                window.location.href = "/auth/sign-out";
              }}
              data-testid="sign-out"
            >
              <LogOut />
              {t("nav.signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
