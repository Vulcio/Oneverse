import type { SetlistSummary, SongbookSummary, TeamSummary } from "@oneverse/core";
import { useMatches } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { OfflineBanner } from "#/components/offline-banner";
import { SiteHeader } from "#/components/site-header";
import { StemDockSlot } from "#/components/stem-dock-slot";
import { SyncDetails } from "#/components/sync-details";
import { stopMetronome, useMetronome } from "#/lib/metronome-engine";
import { usePagesReady } from "#/lib/neighbours";
import { useRecordingClickBridge } from "#/lib/recording-click";
import { useStayAwake } from "#/lib/stay-awake";
import { useSyncBridge } from "#/lib/sync-client";
import { unloadStems, useStems } from "#/lib/stem-engine";
import { useYouTube } from "#/lib/youtube-player";
import type { AppSession } from "@oneverse/app/server-auth";
import { NestedSidebar } from "#/components/nested-sidebar";
import { SidebarInset, SidebarProvider } from "@oneverse/ui/components/sidebar";
import { PageBeatBackdrop } from "#/components/metronome-display";
import { useRecordingLockNotice } from "#/lib/recording-lock";

export function AppShell({
  session,
  teams,
  songbooks,
  setlists,
  children,
}: {
  session: AppSession;
  teams: TeamSummary[];
  songbooks: SongbookSummary[];
  setlists: SetlistSummary[];
  children: ReactNode;
}) {
  const fullScreen = useMatches({ select: (matches) => matches.some((match) => match.staticData.fullScreen) });
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null);
  // The screen stays on over a song, a set, the metronome.
  useStayAwake();
  usePagesReady(fullScreen);
  // Sync play (issue #13): back on after a reload; the leader's metronome sent out.
  useSyncBridge();
  // The metronome with the recording (issue #100).
  useRecordingClickBridge();
  // Nothing plays over a take (issue #501): says why.
  useRecordingLockNotice();
  // Signed out (or out of the app): the stems and the metronome stop.
  useEffect(
    () => () => {
      unloadStems();
      stopMetronome();
    },
    [],
  );
  if (fullScreen) {
    // Live (issue #154): the song takes the whole screen but the sidebar - on a
    // wider screen open beside it, the set's songs listed; on a phone a sheet
    // its header's button opens.
    return (
      <>
        <SidebarProvider>
          <ShellSidebar session={session} teams={teams} songbooks={songbooks} setlists={setlists} />
          <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        </SidebarProvider>
        <Players metronome={false} />
        <SyncDetails />
      </>
    );
  }
  return (
    <StemDockSlot.Provider value={dockSlot}>
      <SidebarProvider>
        <ShellSidebar session={session} teams={teams} songbooks={songbooks} setlists={setlists} />
        {/* Positioned and isolated: the beat behind the page (issue #107) sits under everything in it, the sidebar aside. */}
        <SidebarInset className="relative isolate">
          <PageBeatBackdrop />
          <SiteHeader admin={session.isGlobalAdmin} />
          <OfflineBanner />
          {/* The page: the whole main area, less its gutter (issue #177) - a page with room to spare uses it rather than
              being narrowed. The gutter (--gutter) lets a part bleed to the edges (.bleed-x, issue #147). */}
          <div className="@container flex-1 px-(--gutter) pt-4 pb-8 sm:pt-8 [--gutter:1rem] md:[--gutter:1.5rem] 2xl:[--gutter:2.5rem]">
            <div className="w-full">{children}</div>
          </div>
          {/* A song's stem player docks here, at the bottom of the screen (issue #64). */}
          <div ref={setDockSlot} className="sticky bottom-0 z-30 empty:hidden" />
          <DockHeight slot={dockSlot} />
        </SidebarInset>
      </SidebarProvider>
      <Players metronome />
      <SyncDetails />
    </StemDockSlot.Provider>
  );
}

const ShellPlayers = lazy(() => import("#/components/shell-players"));

/**
 * The stem player's and the metronome's way back, and the YouTube frame
 * (issue #343): loaded once something has played, and kept from then on so
 * the video's frame isn't taken away under it.
 */
function Players({ metronome }: { metronome: boolean }) {
  const stems = useStems();
  const ticking = useMetronome();
  const youtube = useYouTube();
  const [wanted, setWanted] = useState(false);
  const playing = stems.playing || ticking.playing || !!youtube.video;
  useEffect(() => {
    if (playing) setWanted(true);
  }, [playing]);
  if (!wanted && !playing) return null;
  return (
    <Suspense fallback={null}>
      <ShellPlayers metronome={metronome} />
    </Suspense>
  );
}

/** The sidebar, the same on every page (issue #668): the rail and its panel; on a phone, both in the menu's sheet. */
function ShellSidebar(props: { session: AppSession; teams: TeamSummary[]; songbooks: SongbookSummary[]; setlists: SetlistSummary[] }) {
  return <NestedSidebar {...props} />;
}

/**
 * The docked stem player's height, as --stem-dock-height on the page, for
 * what docks at the bottom too (the chord diagrams, issue #212) to sit
 * above it.
 */
function DockHeight({ slot }: { slot: HTMLElement | null }) {
  useEffect(() => {
    if (!slot) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--stem-dock-height", `${slot.offsetHeight}px`));
    observer.observe(slot);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--stem-dock-height");
    };
  }, [slot]);
  return null;
}
