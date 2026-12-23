import type { AppSession } from "@oneverse/app/session";
import { oneverseUrl } from "@oneverse/app/public-env";
import { APP_LOOKS, AppSwitcher } from "@oneverse/app/components/app-switcher";
import { Link } from "@tanstack/react-router";
import { Clock, HelpCircle, ListChecks, LogOut, Presentation, UserRound, UsersRound } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@oneverse/ui/components/tooltip";
import { cn } from "@oneverse/ui/lib/utils";
import { apiClient } from "#/lib/api-client";

/** One of the rail's items: its icon over its name, a link or a button. */
export interface RailItem {
  id: string;
  label: string;
  icon: ReactNode;
  active?: boolean;
  /** What it is: a link (`<Link … />`) or a button (`<button type="button" onClick … />`), drawn as a rail item. */
  element: ReactElement<Record<string, unknown>>;
  /** Apart, at the foot of the items. */
  apart?: boolean;
}

/** Where the browsing rail leads (issue #690): the decks, the last changed, the shared ones, and the quizzes (issue #649) when they're open to them. */
export type BrowseRailItem = "all" | "recent" | "shared" | "quizzes";

export function browseRailItems(t: (key: string) => string, active: BrowseRailItem | null, session: AppSession): RailItem[] {
  const decks = (["all", "recent", "shared"] as const).map((one) => ({
    id: one,
    label: t(`slidesApp.browse.rail.${one}`),
    icon: one === "all" ? <Presentation /> : one === "recent" ? <Clock /> : <UsersRound />,
    active: active === one,
    element: <Link to="/decks" search={one === "all" ? {} : { view: one }} data-testid={`rail-${one}`} />,
  }));
  // Not for everyone yet: Admin > Features opens them.
  if (!session.features?.includes("quizzes")) return decks;
  return [...decks, { id: "quizzes", label: t("slidesApp.quizzes.rail"), icon: <ListChecks />, active: active === "quizzes", element: <Link to="/quizzes" data-testid="rail-quizzes" /> }];
}

/**
 * Oneverse Slides' rail (issue #690), as Songverse has one (issue #668): the
 * app's logo on top, which opens the other apps; the items, which change with
 * what's open (the decks, or a deck being edited); one's account at the foot.
 */
export function Rail({ session, items }: { session: AppSession; items: RailItem[] }) {
  const { t } = useTranslation();
  const Logo = APP_LOOKS.slides.icon;
  const logo = (
    <Link to="/decks" aria-label="Oneverse Slides" className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg [&_svg]:size-5", APP_LOOKS.slides.tint)} data-testid="nav-decks">
      <Logo />
    </Link>
  );
  const at = items.findIndex((item) => item.apart);
  const top = at < 0 ? items : items.slice(0, at);
  const apart = at < 0 ? [] : items.slice(at);
  return (
    <nav className="flex h-full w-[4.75rem] shrink-0 flex-col border-r bg-muted/40 max-sm:w-14" aria-label={t("nav.rail")} data-testid="slides-rail">
      <div className="flex shrink-0 justify-center pt-3 pb-2">
        <AppSwitcher current="slides" api={apiClient} admin={session.isGlobalAdmin} logo alone={logo} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1">
        {top.map((item) => (
          <RailButton key={item.id} item={item} />
        ))}
        {apart.length ? <div className="my-1.5 h-px w-9 shrink-0 bg-border" /> : null}
        {apart.map((item) => (
          <RailButton key={item.id} item={item} />
        ))}
      </div>
      <div className="flex shrink-0 justify-center border-t pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <AccountMenu session={session} />
      </div>
    </nav>
  );
}

function RailButton({ item }: { item: RailItem }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={item.element}
        aria-label={item.label}
        aria-current={item.active ? "true" : undefined}
        data-active={item.active || undefined}
        className={cn(
          "flex w-full shrink-0 flex-col items-center gap-0.5 rounded-md px-0.5 py-1.5 text-center text-[0.625rem] leading-tight text-foreground/75 outline-none select-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:py-2 [&>svg]:size-5",
          item.active && "bg-muted font-medium text-foreground",
        )}
      >
        {item.icon}
        <span className="w-full hyphens-auto break-words max-sm:sr-only">{item.label}</span>
      </TooltipTrigger>
      <TooltipContent side="right" className="pointer-events-none sm:hidden">
        {item.label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Who's signed in: their account (Oneverse's, issue #303), help, signing out. */
function AccountMenu({ session }: { session: AppSession }) {
  const { t, i18n } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={session.displayName} data-testid="user-menu" />}>
        <EntityAvatar name={session.displayName} color={null} avatarUrl={session.avatarUrl} size={32} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end">
        <DropdownMenuLabel className="flex flex-col">
          <span>{session.displayName}</span>
          <span className="text-xs font-normal text-muted-foreground">{session.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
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
  );
}
