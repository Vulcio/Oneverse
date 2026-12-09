import { Link, useRouterState } from "@tanstack/react-router";
import { Code, HardDrive, HelpCircle, KeyRound, LayoutDashboard, LogOut, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SOURCE_CODE_URL } from "@oneverse/core";
import type { AppSession } from "@oneverse/app/server-auth";
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuLinkItem, DropdownMenuSeparator } from "@oneverse/ui/components/dropdown-menu";
import { apiClient } from "#/lib/api-client";
import { docsUrl, docsView } from "#/lib/docs";
import { forgetOffline } from "#/lib/offline-db";
import { setTheme, useMode } from "#/lib/mode";
import { forgetSmartLists } from "#/lib/smart-lists";
import { forgetQuickSelection } from "#/lib/quick-selection";

/** The account menu (your name, at the bottom of the sidebar): dashboard, settings, offline, help, sign out. */
export function AccountMenuContent({ session, side, align }: { session: AppSession; side: "top" | "right"; align: "start" | "end" }) {
  const { t, i18n } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
      <DropdownMenuContent align={align} side={side} className="w-60">
        <DropdownMenuLabel className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{session.displayName}</span>
            <span className="block truncate text-xs font-normal text-muted-foreground">{session.email}</span>
          </span>
          {/* Edit and Practice's light or dark theme; Live is always dark (issue #67). */}
          <ThemeToggle />
        </DropdownMenuLabel>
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

/** A sun or a moon: Edit and Practice's theme, the other way. Not in Live, which is always dark. */
function ThemeToggle() {
  const { t } = useTranslation();
  const { mode, theme } = useMode();
  if (mode === "live") return null;
  const label = theme === "dark" ? t("mode.lightTheme") : t("mode.darkTheme");
  return (
    <button
      type="button"
      className="flex size-8 shrink-0 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent hover:text-accent-foreground [&_svg]:size-4"
      aria-label={label}
      title={label}
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        setTheme(next);
        // Kept on the account (issue #540), so every app and device follows; as this device is, that's Auto.
        const device = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        void apiClient.updateMe({ theme: next === device ? "auto" : next }).catch(() => {});
      }}
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </button>
  );
}
