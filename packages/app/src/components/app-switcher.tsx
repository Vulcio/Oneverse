import type { AppKey, AppLink } from "@oneverse/core";
import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, ChevronDown, House, Monitor, Music, Presentation, ShieldCheck, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuLinkItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { appHref, loadApps } from "../apps";
import { oneverseUrl } from "../public-env";

/** Each app's icon (issue #552), in the order they're listed; its colours are the theme's (`AppTile`). */
const APP_ICONS: Record<AppKey, LucideIcon> = { oneverse: House, plan: CalendarDays, songverse: Music, slides: Presentation, screen: Monitor };
const APP_ORDER = Object.keys(APP_ICONS) as AppKey[];

/** The apps in the same order everywhere (issue #855). */
export const inAppOrder = (apps: AppLink[]): AppLink[] => [...apps].sort((a, b) => APP_ORDER.indexOf(a.app) - APP_ORDER.indexOf(b.app));

/** An app's icon on its two colours (issue #855): its logo, and its tile in the switcher and on the home. */
export function AppTile({ app, className }: { app: AppKey; className?: string }) {
  const Icon = APP_ICONS[app];
  return (
    <span data-app={app} className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg bg-app [&_svg]:size-5", className)} aria-hidden>
      <Icon />
    </span>
  );
}

/** An app's name, as its tile and the switcher show it. */
export function useAppName(): (app: AppKey) => string {
  const { t } = useTranslation();
  return useCallback((app: AppKey) => ({ oneverse: "Oneverse", plan: "Plan", songverse: "Songverse", screen: t("hub.screen"), slides: "Slides" })[app], [t]);
}

/** What an app is for, in a few words (issue #538). */
export function useAppText(): (app: AppKey) => string {
  const { t } = useTranslation();
  return useCallback((app: AppKey) => t(`hub.${app}Text`), [t]);
}

/** The apps they can open (issue #552), null while asked. */
export function useApps(api: { listMyApps(): Promise<AppLink[]> }): AppLink[] | null {
  const [apps, setApps] = useState<AppLink[] | null>(null);
  useEffect(() => {
    let live = true;
    loadApps(api)
      // Songverse not theirs yet (issue #622): the hub's tile offers it, the switcher leaves it out.
      .then((found) => live && setApps(inAppOrder(found.filter((link) => !link.turnOn))))
      .catch(() => live && setApps([]));
    return () => {
      live = false;
    };
  }, [api]);
  return apps;
}

/**
 * The app switcher (issue #552): the app's logo and name, on top of every
 * app's sidebar (issue #668), a small chevron on the logo's corner saying it
 * opens; on a phone, in the top bar (`bar`), the name beside the logo. It
 * lists the apps one can open, what each is for, and where one is; each opens
 * at the same place where it has one (a team, a date, a set), else at its
 * home. The logo is drawn with the rest of the page, on the server too; the
 * list comes after (a spinner meanwhile). With nowhere else to go, the logo is
 * only a link home (`home`).
 *
 * For a global admin (`admin`), Admin too, under the apps: it's Oneverse's,
 * the same from every app (issue #850).
 */
export function AppSwitcher({ current, api, admin = false, home, bar = false }: { current: AppKey; api: { listMyApps(): Promise<AppLink[]> }; admin?: boolean; home: string; bar?: boolean }) {
  const { t } = useTranslation();
  const name = useAppName();
  const text = useAppText();
  const apps = useApps(api);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // Hidden only once the API said there's nowhere else to go.
  if (!admin && apps && apps.filter((one) => one.app !== current).length === 0) return <AppHomeLink current={current} home={home} bar={bar} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<button type="button" aria-label={`${name(current)}, ${t("hub.switchApp")}`} title={t("hub.switchApp")} className={logoClass(bar)} data-testid={bar ? "app-switcher-bar" : "app-switcher"} />}
      >
        <Logo app={current} name={name(current)} bar={bar} opens />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-1rem)]" data-testid="app-switcher-menu">
        <DropdownMenuLabel>{t("hub.apps")}</DropdownMenuLabel>
        {apps === null ? (
          <DropdownMenuItem disabled className="py-2" data-testid="app-switcher-loading">
            <Spinner label={t("common.loading")} />
          </DropdownMenuItem>
        ) : null}
        {(apps ?? []).map((link) => {
          const here = link.app === current;
          const content = (
            <>
              <AppTile app={link.app} className="size-9" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{name(link.app)}</span>
                <span className="block truncate text-xs text-muted-foreground">{text(link.app)}</span>
              </span>
              {here ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{t("hub.youAreHere")}</span> : null}
            </>
          );
          // This one: marked, nowhere to go.
          return here ? (
            <DropdownMenuItem key={link.app} disabled aria-current="page" className="gap-3 py-2 data-disabled:opacity-100" data-testid={`app-switcher-${link.app}`}>
              {content}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuLinkItem key={link.app} href={appHref(link, pathname)} className="gap-3 py-2" data-testid={`app-switcher-${link.app}`}>
              {content}
            </DropdownMenuLinkItem>
          );
        })}
        {admin ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLinkItem href={`${oneverseUrl()}/admin`} className="gap-3 py-2" data-testid="app-switcher-admin">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted [&_svg]:size-5">
                <ShieldCheck />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t("nav.admin")}</span>
                <span className="block truncate text-xs text-muted-foreground">{t("hub.adminText")}</span>
              </span>
            </DropdownMenuLinkItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const logoClass = (bar: boolean) => cn("flex min-w-0 items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring", bar ? "gap-2.5" : "flex-col gap-1.5");

/** The app's logo and name as a link to its home: nowhere to switch to, or not yet (awaiting approval). */
export function AppHomeLink({ current, home, bar = false }: { current: AppKey; home: string; bar?: boolean }) {
  const name = useAppName();
  return (
    <Link to={home} aria-label={name(current)} className={logoClass(bar)} data-testid={bar ? "app-home-bar" : "app-home"}>
      <Logo app={current} name={name(current)} bar={bar} />
    </Link>
  );
}

function Logo({ app, name, bar, opens = false }: { app: AppKey; name: string; bar: boolean; opens?: boolean }) {
  return (
    <>
      <span className="relative">
        <AppTile app={app} className={bar ? "size-8 [&_svg]:size-4.5" : "size-11 rounded-xl [&_svg]:size-6 rail-compact:size-9 rail-compact:rounded-lg rail-compact:[&_svg]:size-5"} />
        {opens ? (
          <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border border-background bg-foreground text-background [&_svg]:size-3" aria-hidden>
            <ChevronDown strokeWidth={3} />
          </span>
        ) : null}
      </span>
      <span className={cn("truncate font-bold text-(--app-ink)", bar ? "text-base max-[359px]:sr-only" : "max-w-full text-xs rail-compact:sr-only")} data-app-name>{name}</span>
    </>
  );
}
