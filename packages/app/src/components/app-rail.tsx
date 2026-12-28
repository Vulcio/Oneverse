import type { ApiClient, AppKey } from "@oneverse/core";
import { HelpCircle, LogOut, UserRound } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@oneverse/ui/components/tooltip";
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { initials } from "@oneverse/ui/lib/initials";
import { cn } from "@oneverse/ui/lib/utils";
import { docsPageUrl } from "../docs";
import type { AppSession } from "../session";
import { AppHomeLink, AppSwitcher } from "./app-switcher";
import { ThemeSwitch } from "./theme-switch";

/** One of the rail's items: its icon over its name, a link or a button. */
export interface RailItem {
  id: string;
  label: string;
  /** Written under its icon in place of its name, which it keeps for a screen reader: a running time. */
  caption?: string;
  icon: ReactNode;
  active?: boolean;
  /** What it is: a link (`<Link … />`) or a button (`<button type="button" onClick … />`), drawn as a rail item. */
  element: ReactElement<Record<string, unknown>>;
  /** Apart, at the foot of the items. */
  apart?: boolean;
  /** Its own page's address: on a page further in, the top bar leads back to it. */
  path?: string;
}

/** One's account, as the app's sidebar offers it. */
export interface RailAccount {
  /** The settings: a page of the app's own, or Oneverse's (a link). */
  settings: ReactElement<Record<string, unknown>>;
  /** The app's page in the docs. */
  docs: string;
  onSignOut: () => void;
  /** Light or dark chosen here; not in an app that's always dark. */
  theme?: boolean;
}

export interface RailProps {
  app: AppKey;
  api: ApiClient;
  session: AppSession;
  items: RailItem[];
  account: RailAccount;
  /** The app's home, where its logo leads when there's no other app. */
  home: string;
  /** Not in an organisation yet (issue #533): no other app to open. */
  alone?: boolean;
}

/**
 * An app's rail (issues #668, #690, #855), the same in every app, in the app's
 * colours: its logo and name on top, which open the other apps; its places, or
 * what's open there; one's account at the foot.
 */
export function AppRail({ app, api, session, items, account, home, alone = false, className, testId = "app-rail" }: RailProps & { className?: string; testId?: string }) {
  return (
    <RailFrame
      items={items}
      className={className}
      testId={testId}
      head={alone ? <AppHomeLink current={app} home={home} /> : <AppSwitcher current={app} api={api} admin={session.isGlobalAdmin} home={home} />}
      foot={<AccountMenu api={api} session={session} account={account} />}
    />
  );
}

/** The rail itself, what's at its head and its foot given: with neither on Oneverse Pulse's own page, which has no account (issue #1025). */
export function RailFrame({ items, head, foot, className, testId = "app-rail" }: { items: RailItem[]; head?: ReactNode; foot?: ReactNode; className?: string; testId?: string }) {
  const { t } = useTranslation();
  const { top, apart } = splitItems(items);
  return (
    <nav className={cn("app-tint bg-app-rail flex h-full w-[4.75rem] shrink-0 flex-col border-r", className)} aria-label={t("nav.rail")} data-testid={testId}>
      <div className="flex shrink-0 justify-center px-1 pt-3 pb-3">{head}</div>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto px-0.5">
        {top.map((item) => (
          <RailButton key={item.id} item={item} />
        ))}
        {apart.length ? <div className="my-1.5 h-px w-9 shrink-0 bg-sidebar-border" /> : null}
        {apart.map((item) => (
          <RailButton key={item.id} item={item} />
        ))}
      </div>
      {foot ? <div className="flex shrink-0 justify-center border-t pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">{foot}</div> : null}
    </nav>
  );
}

/** The same in a phone's menu, where there's room for each name beside its icon. */
export function AppMenu({ app, api, session, items, account, home, alone = false }: RailProps) {
  const { t } = useTranslation();
  const { top, apart } = splitItems(items);
  return (
    <nav className="app-tint bg-app-rail flex h-full flex-col" aria-label={t("nav.rail")} data-testid="app-menu">
      <div className="flex shrink-0 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">{alone ? <AppHomeLink current={app} home={home} bar /> : <AppSwitcher current={app} api={api} admin={session.isGlobalAdmin} home={home} bar />}</div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2">
        {top.map((item) => (
          <RailButton key={item.id} item={item} wide />
        ))}
        {apart.length ? <div className="mx-3 my-1.5 h-px shrink-0 bg-sidebar-border" /> : null}
        {apart.map((item) => (
          <RailButton key={item.id} item={item} wide />
        ))}
      </div>
      <div className="shrink-0 border-t p-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <AccountMenu api={api} session={session} account={account} wide />
      </div>
    </nav>
  );
}

const splitItems = (items: RailItem[]) => ({ top: items.filter((item) => !item.apart), apart: items.filter((item) => item.apart) });

const itemClass = "shrink-0 rounded-md text-sidebar-foreground/85 outline-none select-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-active:bg-sidebar-accent data-active:font-semibold data-active:text-sidebar-accent-foreground [&>svg]:size-5 [&>svg]:shrink-0";

function RailButton({ item, wide = false }: { item: RailItem; wide?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={item.element}
        aria-label={item.caption ? `${item.label}, ${item.caption}` : item.label}
        aria-current={item.active ? "true" : undefined}
        data-active={item.active || undefined}
        className={cn(itemClass, wide ? "flex h-11 w-full items-center gap-3 px-3 text-sm" : "flex w-full flex-col items-center gap-0.5 py-1.5 text-center text-[0.625rem] leading-tight max-sm:py-2")}
      >
        {item.icon}
        <span className={wide ? "truncate" : "w-full hyphens-auto break-words max-sm:sr-only"}>{item.caption ?? item.label}</span>
      </TooltipTrigger>
      <TooltipContent side="right" className={cn("pointer-events-none", wide ? "hidden" : "sm:hidden")}>
        {item.label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Who's signed in: their settings, light or dark (issue #422), help, signing out. */
function AccountMenu({ api, session, account, wide = false }: { api: ApiClient; session: AppSession; account: RailAccount; wide?: boolean }) {
  const { t, i18n } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className={cn("shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-ring", wide ? "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-sidebar-accent" : "rounded-full")}
            aria-label={session.displayName}
            data-testid="user-menu"
          />
        }
      >
        <Avatar className="size-8">
          {session.avatarUrl ? <AvatarImage src={sizedAvatarUrl(session.avatarUrl, 32)} alt="" /> : null}
          <AvatarFallback className="text-xs">{initials(session.displayName)}</AvatarFallback>
        </Avatar>
        {wide ? <span className="truncate font-medium">{session.displayName}</span> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={wide ? "top" : "right"} align={wide ? "start" : "end"} className="min-w-60 [&_[role=menuitem]_svg]:size-4">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate">{session.displayName}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{session.email}</span>
        </DropdownMenuLabel>
        {account.theme ? (
          <div className="px-2 pb-1.5">
            {/* Kept on the account (issue #540), so every app and device follows. */}
            <ThemeSwitch onChange={(choice) => void api.updateMe({ theme: choice === "device" ? "auto" : choice })} />
          </div>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem render={account.settings} data-testid="nav-account">
          <UserRound />
          {t("nav.account")}
        </DropdownMenuItem>
        <DropdownMenuItem render={<a href={docsPageUrl(account.docs, i18n.language)} target="_blank" rel="noopener" />}>
          <HelpCircle />
          {t("nav.help")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={account.onSignOut} data-testid="sign-out">
          <LogOut />
          {t("nav.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
