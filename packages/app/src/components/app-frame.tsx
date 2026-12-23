import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, Menu } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@oneverse/ui/components/sheet";
import { useIsMobile } from "@oneverse/ui/hooks/use-mobile";
import { AppMenu, AppRail, type RailProps } from "./app-rail";
import { AppHomeLink, AppSwitcher } from "./app-switcher";

/**
 * An app's page (issue #855), the same in Oneverse, Plan and Screen: its rail
 * down the side, a neutral bar on top with the app's actions and, on a page
 * further in (an event's date), the way back to its place, and the page over
 * all the room there is. On a phone the bar has the app's
 * logo and name, and a button that opens the rail as a menu.
 */
export function AppFrame({ actions, children, ...rail }: RailProps & { /** At the bar's end: the bell. */ actions?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // A place's own page has its name as its title already.
  const from = rail.items.find((item) => item.active && item.path && item.path !== pathname);
  return (
    <div className="flex min-h-dvh bg-background text-foreground" data-app-frame>
      {isMobile ? null : <AppRail {...rail} className="sticky top-0 h-dvh max-md:hidden" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 md:px-6 2xl:px-10">
          <div className="flex min-w-0 items-center gap-2 md:hidden">
            <Button variant="ghost" size="icon" aria-label={t("hub.menu")} onClick={() => setOpen(true)} data-testid="app-menu-open">
              <Menu />
            </Button>
            {rail.alone ? <AppHomeLink current={rail.app} home={rail.home} bar /> : <AppSwitcher current={rail.app} api={rail.api} admin={rail.session.isGlobalAdmin} home={rail.home} bar />}
          </div>
          {from ? (
            <Link to={from.path} className="-ml-1.5 flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground hover:text-foreground max-md:hidden" data-testid="app-bar-back">
              <ChevronLeft className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{from.label}</span>
            </Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>
        </header>
        <main className="@container w-full min-w-0 flex-1 px-4 py-6 md:px-6 2xl:px-10">{children}</main>
      </div>
      <Sheet open={isMobile && open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 gap-0 p-0 [&>button]:hidden">
          <SheetTitle className="sr-only">{t("hub.menu")}</SheetTitle>
          <SheetDescription className="sr-only">{t("nav.rail")}</SheetDescription>
          {/* Following a link closes the menu; the account's and the apps' menus leave it open. */}
          <div
            className="h-full"
            onClick={(event) => {
              if (event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
            }}
          >
            <AppMenu {...rail} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
