import { Link, useRouterState } from "@tanstack/react-router";
import { Code, HardDrive, HelpCircle, KeyRound, LayoutDashboard, LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SOURCE_CODE_URL } from "@oneverse/core";
import type { AppSession } from "@oneverse/app/server-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuLinkItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { initials } from "@oneverse/ui/lib/initials";
import { SongverseThemeSwitch } from "#/components/theme-choice";
import { apiClient } from "#/lib/api-client";
import { docsUrl, docsView } from "#/lib/docs";
import { forgetOffline } from "#/lib/offline-db";
import { useMode } from "#/lib/mode";
import { forgetSmartLists } from "#/lib/smart-lists";
import { forgetQuickSelection } from "#/lib/quick-selection";

/** One's account at the foot of the sidebar, and its menu. */
export function AccountMenu({ session, phone = false }: { session: AppSession; phone?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="account-menu" aria-label={session.displayName} />}>
        <Avatar className="size-8">
          {session.avatarUrl ? <AvatarImage src={sizedAvatarUrl(session.avatarUrl, 32)} alt="" /> : null}
          <AvatarFallback className="text-xs">{initials(session.displayName)}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <AccountMenuContent session={session} side={phone ? "top" : "right"} align={phone ? "start" : "end"} />
    </DropdownMenu>
  );
}

/** The account menu (your name, at the bottom of the sidebar): dashboard, settings, offline, help, sign out. */
function AccountMenuContent({ session, side, align }: { session: AppSession; side: "top" | "right"; align: "start" | "end" }) {
  const { t, i18n } = useTranslation();
  const { mode } = useMode();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
      <DropdownMenuContent align={align} side={side} className="w-60">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate font-medium">{session.displayName}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{session.email}</span>
        </DropdownMenuLabel>
        {/* Light or dark, as in the other apps' menus (issue #960), kept on the account so every app and device follows
            (issue #540). It stays there in Live, which is always dark, and says so: a choice seemed to do nothing. */}
        <div className="flex flex-col items-start gap-1.5 px-2 pb-1.5">
          <SongverseThemeSwitch onChange={(choice) => void apiClient.updateMe({ theme: choice === "device" ? "auto" : choice }).catch(() => {})} />
          {mode === "live" ? <p className="text-xs text-muted-foreground" data-testid="theme-live-note">{t("mode.liveStaysDark")}</p> : null}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLinkItem render={<Link to="/dashboard" />}>
            <LayoutDashboard />
            {t("nav.dashboard")}
          </DropdownMenuLinkItem>
        <DropdownMenuLinkItem render={<Link to="/settings/$section" params={{ section: "account" }} />} data-testid="nav-settings">
            <KeyRound />
            {t("nav.account")}
          </DropdownMenuLinkItem>
        <DropdownMenuLinkItem render={<Link to="/offline" />}>
            <HardDrive />
            {t("nav.offlineStorage")}
          </DropdownMenuLinkItem>
        <DropdownMenuLinkItem render={<a href={docsUrl(pathname, i18n.language, docsView(session))} target="_blank" rel="noopener" data-testid="nav-docs" />}>
            <HelpCircle />
            {t("nav.help")}
          </DropdownMenuLinkItem>
        {/* AGPL-3.0, section 13: the source, offered to whoever uses it. */}
        <DropdownMenuLinkItem render={<a href={SOURCE_CODE_URL} target="_blank" rel="noopener" data-testid="source-code" />}>
            <Code />
            {t("nav.sourceCode")}
          </DropdownMenuLinkItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            forgetSmartLists();
            forgetQuickSelection();
            // This app's session, then Oneverse's (issue #303).
            void forgetOffline().then(() => {
              window.location.href = "/auth/sign-out";
            });
          }}
        >
          <LogOut />
          {t("nav.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
  );
}
