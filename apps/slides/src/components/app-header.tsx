import type { AppSession } from "@oneverse/app/session";
import { oneverseUrl } from "@oneverse/app/public-env";
import { Link } from "@tanstack/react-router";
import { HelpCircle, LogOut, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { AppSwitcher } from "@oneverse/app/components/app-switcher";
import { SlidesBrand } from "#/components/brand";
import { apiClient } from "#/lib/api-client";

/** Oneverse Slides' header (issue #646): its name, the other apps (issue #552), and who's signed in. */
export function AppHeader({ session }: { session: AppSession }) {
  const { t, i18n } = useTranslation();
  return (
    <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
      <div className="flex h-14 items-center gap-1 px-3 sm:gap-4 sm:px-4">
        <div className="flex flex-1 items-center gap-1">
          <Link to="/decks" className="flex items-center gap-2 font-semibold" aria-label="Oneverse Slides" data-testid="nav-decks">
            <SlidesBrand compact />
          </Link>
          <AppSwitcher current="slides" api={apiClient} />
        </div>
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
            {/* The account is Oneverse's (issue #303). */}
            <DropdownMenuItem render={<a href={`${oneverseUrl()}/settings/account`} />} data-testid="nav-account">
              <UserRound />
              {t("nav.account")}
            </DropdownMenuItem>
            <DropdownMenuItem render={<a href={`https://docs.oneverse.top${i18n.language.startsWith("fr") ? "/fr" : ""}/slides/`} target="_blank" rel="noopener" />}>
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
