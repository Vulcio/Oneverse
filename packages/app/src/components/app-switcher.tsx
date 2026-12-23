import type { AppKey, AppLink } from "@oneverse/core";
import { useRouterState } from "@tanstack/react-router";
import { CalendarDays, Check, ChevronDown, House, LayoutGrid, Monitor, Music, Presentation, ShieldCheck, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuLinkItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { appHref, loadApps } from "../apps";
import { oneverseUrl } from "../public-env";

/** Each app's icon and colour (issue #552): the hub's tiles and the switcher's. */
export const APP_LOOKS: Record<AppKey, { icon: LucideIcon; tint: string }> = {
  oneverse: { icon: House, tint: "bg-primary/10 text-primary" },
  plan: { icon: CalendarDays, tint: "bg-teal-500/10 text-teal-700 dark:text-teal-300" },
  songverse: { icon: Music, tint: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300" },
  screen: { icon: Monitor, tint: "bg-orange-500/10 text-orange-700 dark:text-orange-300" },
  slides: { icon: Presentation, tint: "bg-rose-500/10 text-rose-700 dark:text-rose-300" },
};

/** An app's name, as its tile and the switcher show it. */
export function useAppName(): (app: AppKey) => string {
  const { t } = useTranslation();
  return useCallback((app: AppKey) => ({ oneverse: "Oneverse", plan: "Plan", songverse: "Songverse", screen: t("hub.screen"), slides: "Slides" })[app], [t]);
}

/** The apps they can open (issue #552), null while asked. */
export function useApps(api: { listMyApps(): Promise<AppLink[]> }): AppLink[] | null {
  const [apps, setApps] = useState<AppLink[] | null>(null);
  useEffect(() => {
    let live = true;
    loadApps(api)
      // Songverse not theirs yet (issue #622): the hub's tile offers it, the switcher leaves it out.
      .then((found) => live && setApps(found.filter((link) => !link.turnOn)))
      .catch(() => live && setApps([]));
    return () => {
      live = false;
    };
  }, [api]);
  return apps;
}

/**
 * The app switcher (issue #552), in every app's header: a grid opening the
 * apps one can open, this one marked; each opens at the same place where it
 * has one (a team, a date, a set), else at its home. The button is drawn
 * with the rest of the header, on the server too; the list comes after (a
 * spinner meanwhile). Nothing to switch to, no button.
 *
 * As the app's logo (`logo`, issue #668): the app's own tile, with a small
 * chevron on its corner saying it opens; with nowhere else to go, `alone`
 * in its place (the logo, as a link home).
 *
 * For a global admin (`admin`), Admin too, under the apps: it's Oneverse's,
 * the same from every app (issue #850).
 */
export function AppSwitcher({
  current,
  api,
  admin = false,
  className,
  logo,
  alone = null,
}: {
  current: AppKey;
  api: { listMyApps(): Promise<AppLink[]> };
  admin?: boolean;
  className?: string;
  logo?: boolean;
  alone?: ReactNode;
}) {
  const { t } = useTranslation();
  const name = useAppName();
  const apps = useApps(api);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // Hidden only once the API said there's nowhere else to go.
  if (!admin && apps && apps.filter((one) => one.app !== current).length === 0) return alone;
  const { icon: Logo, tint: logoTint } = APP_LOOKS[current];
  return (
    <DropdownMenu>
      {logo ? (
        <DropdownMenuTrigger
          render={<button type="button" aria-label={t("hub.switchApp")} title={t("hub.switchApp")} className={cn("relative flex size-10 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5", logoTint, className)} data-testid="app-switcher" />}
        >
          <Logo />
          <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border border-background bg-foreground text-background [&_svg]:size-3!" aria-hidden>
            <ChevronDown strokeWidth={3} />
          </span>
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("hub.switchApp")} title={t("hub.switchApp")} className={className} data-testid="app-switcher" />}>
          <LayoutGrid />
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={logo ? "start" : "end"} className="min-w-52" data-testid="app-switcher-menu">
        <DropdownMenuLabel>{t("hub.apps")}</DropdownMenuLabel>
        {apps === null ? (
          <DropdownMenuItem disabled className="py-2" data-testid="app-switcher-loading">
            <Spinner label={t("common.loading")} />
          </DropdownMenuItem>
        ) : null}
        {(apps ?? []).map((link) => {
          const { icon: Icon, tint } = APP_LOOKS[link.app];
          const here = link.app === current;
          const content = (
            <>
              <span className={cn("flex size-7 items-center justify-center rounded-md [&_svg]:size-4", tint)}>
                <Icon />
              </span>
              <span className="flex-1">{name(link.app)}</span>
              {here ? <Check className="size-4 text-muted-foreground" /> : null}
            </>
          );
          // This one: marked, nowhere to go.
          return here ? (
            <DropdownMenuItem key={link.app} disabled aria-current="page" className="gap-3 py-2 font-semibold data-disabled:opacity-100" data-testid={`app-switcher-${link.app}`}>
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
              <span className="flex size-7 items-center justify-center rounded-md bg-muted [&_svg]:size-4">
                <ShieldCheck />
              </span>
              <span className="flex-1">{t("nav.admin")}</span>
            </DropdownMenuLinkItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
