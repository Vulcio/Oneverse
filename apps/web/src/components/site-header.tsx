import { AppSwitcher } from "@oneverse/app/components/app-switcher";
import { CommandSearch } from "#/components/command-search";
import { MetronomeButton } from "#/components/metronome-button";
import { ModeSwitch } from "#/components/mode-switch";
import { NotificationBell } from "@oneverse/planning/components/notification-bell";
import { SidebarTrigger } from "@oneverse/ui/components/sidebar";
import { apiClient } from "#/lib/api-client";
import { useMode } from "#/lib/mode";
import { usePageBeat } from "#/lib/song-beat";
import { cn } from "@oneverse/ui/lib/utils";

/**
 * The top of every page: the sidebar's toggle, search, notifications and the
 * mode switch - and on a phone, where the sidebar's in the menu, the metronome (issue #1010). The other apps are under Songverse's logo, in the sidebar
 * (on a phone, here).
 * No breadcrumb (issue #67): the sidebar shows where you are, and the
 * page's own title names it.
 */
export function SiteHeader({ admin }: { admin: boolean }) {
  const { mode } = useMode();
  // The beat behind the page (issue #107) shows through it, the page still blurred as it scrolls under.
  const beat = !!usePageBeat();

  return (
    // Always in view at the top, as the page scrolls under it.
    <header className={cn("sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-b-2", beat ? "bg-background/40 backdrop-blur-sm" : "bg-background", mode !== "edit" && "border-b-primary")}>
      {/* A container: what fits goes by the room the sidebar leaves, not the screen's width (an upright iPad). */}
      <div className="@container flex w-full min-w-0 items-center gap-1 px-2 md:gap-2 md:px-4">
        <SidebarTrigger className="-ml-1" />
        {/* On a phone the sidebar's a sheet: which app this is, and the others, here (issue #855); its name
            only where it fits whole beside the buttons. */}
        <div className="flex min-w-0 max-[374px]:[&_[data-app-name]]:sr-only md:hidden">
          <AppSwitcher current="songverse" api={apiClient} admin={admin} home="/library" bar />
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-0 md:gap-2">
          <CommandSearch />
          <MetronomeButton className="md:hidden" />
          <NotificationBell />
          <ModeSwitch />
        </div>
      </div>
    </header>
  );
}
