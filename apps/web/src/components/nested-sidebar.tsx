import { AppSwitcher } from "@oneverse/app/components/app-switcher";
import { oneverseUrl } from "@oneverse/app/public-env";
import { songCredit, parseLyricsQuery, SET_LIST_DETAILS, setListing, songbookMatches, songbookReferences, type SetListDetailValue, type SetTransitionValue } from "@oneverse/core";
import { canEditSetItem, keptSetDetail, keptSongbook, onlineOrKept, transposeKey, type ListSongVersionsQuery, type PeopleOverview, type SetlistDetail, type SetlistSummary, type SetSegment, type SongbookDetail, type SongbookSummary, type SongVersionSummary, type TeamSummary } from "@oneverse/core";
import { Link, useNavigate, useRouter, useRouterState, type LinkProps } from "@tanstack/react-router";
import {
  BookOpen,
  BookText,
  Building2,
  ArrowRightLeft,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Contact,
  Gauge,
  GripVertical,
  HandHelping,
  LayoutDashboard,
  ListChecks,
  ListFilter,
  ListMusic,
  Metronome,
  MicVocal,
  Monitor,
  MonitorPlay,
  Music,
  Music2,
  Pin,
  PinOff,
  Plus,
  Quote,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Tags,
  Trash2,
  UsersRound,
  Waypoints,
  Wrench,
  X,
} from "lucide-react";
import { bibleTurnedOn } from "#/lib/bible";
import { ReorderRows, useReorderRow } from "#/lib/reorder-rows";
import { createContext, Fragment, useContext, useEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CommunityIcon } from "#/components/community-icon";
import { MetronomePanel } from "#/components/metronome-button";
import { AccountMenuContent } from "#/components/account-menu";
import { useSetDrop, type SetDropTarget } from "#/components/set-drop";
import { useLibraryCounts, useSongRequestCount } from "#/lib/sidebar-counts";
import { useQuickSelection } from "#/lib/quick-selection";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { RowMenu, menuRow } from "@oneverse/ui/components/row-menu";
import { useSetItemMenu, useSetMenu, useSongbookMenu, useSongMenu } from "#/components/row-menus";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { TransitionPicker, TransitionSymbol } from "#/components/set-transition";
import { setDetailValue, toggleSetDetail, useSetDetails } from "#/lib/set-details";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { Input } from "@oneverse/ui/components/input";
import { Sidebar, SidebarRail, useSidebar } from "@oneverse/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@oneverse/ui/components/tooltip";
import { apiClient } from "#/lib/api-client";
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { initials } from "@oneverse/ui/lib/initials";
import { useMetronome, useMetronomeBeat } from "#/lib/metronome-engine";
import { useMode } from "#/lib/mode";
import { clearSetProgress } from "#/lib/set-progress";
import { setStackSegues, useStackSegues } from "#/lib/live-stack";
import { useShownSetProgress, useSync } from "#/lib/sync-client";
import type { AppSession } from "@oneverse/app/server-auth";
import { deviceStorage } from "#/lib/offline-data";
import { announceSetChanged, setItemTitle, setlistTitle, setOwnerLabel, transposeLabel, useSetChanged } from "#/lib/setlists";
import { smartListSearch, useSmartLists } from "#/lib/smart-lists";
import { filtersOf, parseLibrarySearch } from "#/routes/_protected/library/-library-search";
import { useMyOrganizations } from "@oneverse/planning/organizations";
import { cn } from "@oneverse/ui/lib/utils";

type Section = "library" | "sets" | "songbooks" | "community" | "teams" | "people" | "tools" | "screens" | "review";

/** The section a page belongs to, if any (the dashboard, My calendar, offline storage and account pages don't). */
const SECTION_PATHS: [string, Section][] = [
  ["/library", "library"],
  ["/sets", "sets"],
  ["/songbooks", "songbooks"],
  ["/teams", "teams"],
  ["/people", "people"],
  ["/organizations", "community"],
  ["/tuner", "tools"],
  ["/transitions", "tools"],
  ["/bible", "tools"],
  ["/screens", "screens"],
  ["/review", "review"],
];
const sectionOf = (pathname: string): Section | null => SECTION_PATHS.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1] ?? null;

/** A song's own page, wherever it was opened from. */
const SONG_PAGE = /^\/(library\/c[a-z0-9]{20,}|sets\/[^/]+\/(songs|live)\/)/;

/** What can be pinned to the rail, beside its group (issue #672). */
type RailPin = "songbooks" | "teams" | "organizations" | "people" | "tuner" | "transitions" | "bible" | "operator";
const RAIL_PINS: RailPin[] = ["songbooks", "teams", "organizations", "people", "tuner", "transitions", "bible", "operator"];
const railPins = createDeviceStore<RailPin[]>("songverse.railPins", {
  fallback: [],
  parse: (raw) => (raw ? (JSON.parse(raw) as unknown[]).filter((pin): pin is RailPin => RAIL_PINS.includes(pin as RailPin)) : []),
  format: (pins) => (pins.length ? JSON.stringify(pins) : null),
});
const togglePin = (pin: RailPin) => {
  const pins = railPins.get();
  railPins.set(pins.includes(pin) ? pins.filter((p) => p !== pin) : [...pins, pin]);
};

/** Matching ignoring case and accents, as the library's search does. */
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** One thing a group holds (issue #672): a page, maybe a panel of its own, maybe pinned to the rail. */
interface RailEntry {
  id: string;
  label: string;
  icon: ReactNode;
  link: LinkProps;
  /** Its own panel (Songbooks, Teams, People), else it's a page alone. */
  panel?: Section;
  pin?: RailPin;
  /** On its page now. */
  here: boolean;
  testId: string;
}

/** One item of the rail (issue #672): a group of the app, opening its panel, its page, or both. */
interface RailGroup {
  id: "library" | "sets" | "calendar" | "community" | "tools" | "screens" | "review";
  label: string;
  icon: ReactNode;
  panel?: Section;
  link?: LinkProps;
  testId?: string;
  entries: RailEntry[];
}

/**
 * The rail's groups (issue #672): Library (Songbooks in it), Sets, My
 * calendar, Community (Teams, Organisations, People), Tools (Tuner,
 * Chord transitions, Bible), Screens (Operator) and Review - few enough to keep their
 * names on a phone. Their entries can be pinned beside them.
 */
function useRailGroups(session: AppSession, teams: TeamSummary[], pathname: string, fromSongbook: string | undefined): RailGroup[] {
  const { t } = useTranslation();
  const organizations = useMyOrganizations();
  const page = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  const hasOrganizations = !!organizations && organizations.mode !== "NONE" && (organizations.organizations.length > 0 || organizations.canCreate);
  const canReview = session.isGlobalAdmin || session.isReviewer;
  const groups: RailGroup[] = [
    {
      id: "library",
      label: t("nav.library"),
      icon: <Music2 />,
      panel: "library",
      link: { to: "/library" },
      entries: [{ id: "songbooks", label: t("nav.songbooks"), icon: <BookOpen />, link: { to: "/songbooks" }, panel: "songbooks", pin: "songbooks", here: page("/songbooks") || !!fromSongbook, testId: "rail-songbooks" }],
    },
    { id: "sets", label: t("nav.sets"), icon: <ListMusic />, panel: "sets", link: { to: "/sets" }, entries: [] },
    // My calendar (issue #235): the dates of all one's teams, a page of its own.
    { id: "calendar", label: t("nav.calendar"), icon: <CalendarDays />, link: { to: "/calendar" }, entries: [] },
    {
      id: "community",
      label: t("nav.community"),
      icon: <CommunityIcon />,
      panel: "community",
      testId: "rail-community",
      entries: [
        { id: "teams", label: t("nav.teams"), icon: <UsersRound />, link: { to: "/teams" }, panel: "teams", pin: "teams", here: page("/teams"), testId: "rail-teams" },
        // The organisations one's in (issue #241), when the server has them.
        ...(hasOrganizations ? [{ id: "organizations", label: t("nav.organizations"), icon: <Building2 />, link: { to: "/organizations" } as LinkProps, pin: "organizations" as const, here: page("/organizations"), testId: "sidebar-organizations" }] : []),
        { id: "people", label: t("nav.people"), icon: <Contact />, link: { to: "/people" }, panel: "people", pin: "people", here: page("/people"), testId: "rail-people" },
      ],
    },
    {
      // The tools (issues #3, #147, #310): pages of their own. The metronome has its own item (`RailMetronome`).
      id: "tools",
      label: t("nav.tools"),
      icon: <Wrench />,
      panel: "tools",
      testId: "rail-tools",
      entries: [
        { id: "tuner", label: t("nav.tuner"), icon: <Gauge />, link: { to: "/tuner" }, pin: "tuner", here: pathname === "/tuner", testId: "rail-tuner" },
        // The chords from one key into another (issue #1003), as between a set's songs.
        { id: "transitions", label: t("nav.transitions"), icon: <ArrowRightLeft />, link: { to: "/transitions" }, pin: "transitions", here: pathname === "/transitions", testId: "rail-transitions" },
        ...(bibleTurnedOn(teams, organizations) ? [{ id: "bible", label: t("nav.bible"), icon: <BookText />, link: { to: "/bible" } as LinkProps, pin: "bible" as const, here: pathname === "/bible", testId: "sidebar-bible" }] : []),
      ],
    },
    {
      // Screens and the operator's console (issues #186, #358).
      id: "screens",
      label: t("nav.screens"),
      icon: <Monitor />,
      panel: "screens",
      link: { to: "/screens" },
      testId: "rail-screens",
      entries: [
        { id: "screens", label: t("nav.screens"), icon: <Monitor />, link: { to: "/screens" }, here: page("/screens"), testId: "panel-screens" },
        { id: "operator", label: t("nav.operator"), icon: <MonitorPlay />, link: { to: "/sets/current", search: { to: "operate" } }, pin: "operator", here: pathname.endsWith("/operate"), testId: "rail-operator" },
      ],
    },
  ];
  if (canReview) groups.push({ id: "review", label: t("nav.review"), icon: <ClipboardCheck />, panel: "review", link: { to: "/review" }, entries: [] });
  return groups;
}

/**
 * The sidebar (issues #80, #668, #672): the same on every page - a rail of
 * the app's groups, and beside it a panel listing what's in the one you're
 * in (Library's lists, the sets, the songbooks…), one level deep: in a set
 * or a songbook, its songs, with a back button to the list of them.
 * The panel is over the page while it's used, or beside it when pinned (issue
 * #1000). Collapsing it (the header's button, its edge, Ctrl/Cmd B) hides it
 * and leaves the rail; pointing at a rail item then shows its panel over the
 * page. On a phone, both are in the menu's sheet.
 */
export function NestedSidebar({
  session,
  teams,
  songbooks,
  setlists,
}: {
  session: AppSession;
  teams: TeamSummary[];
  songbooks: SongbookSummary[];
  setlists: SetlistSummary[];
}) {
  const { t } = useTranslation();
  const { isMobile, state, open, setOpen, openMobile, setOpenMobile, floating } = useSidebar();
  // A song opened from a songbook stays in the songbook (issue #80).
  const { section, fromSongbook, pathname } = useSidebarSection();
  const groups = useRailGroups(session, teams, pathname, fromSongbook);
  // The panel shows the section you're in; on a page outside them (the dashboard…), the last one.
  const [panel, setPanel] = useState<Section>(section ?? "library");
  useEffect(() => {
    if (section) setPanel(section);
  }, [section, openMobile]);
  // Pointing at a rail item (issue #672, a mouse or trackpad): its panel for as long as you're in the sidebar.
  const [preview, setPreview] = useState<Section | null>(null);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setPreview(null), [pathname]);
  // The last move over what the panel opened, wherever it's drawn: React carries it back to the panel (a menu's or a dialog's backdrop too).
  const within = useRef<Event | null>(null);
  // Gone a moment after the pointer leaves the sidebar - not while it crosses a tooltip or a menu of the panel's.
  useEffect(() => {
    if (preview === null || isMobile) return;
    const stay = () => {
      clearTimeout(leaving.current);
      leaving.current = undefined;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const target = event.target instanceof Element ? event.target : null;
      if (within.current === event) return stay();
      if (target && (box.current?.contains(target) || target.closest('[role="menu"], [role="dialog"], [role="listbox"], [role="tooltip"]'))) return stay();
      leaving.current ??= setTimeout(() => {
        leaving.current = undefined;
        setPreview(null);
      }, 300);
    };
    document.addEventListener("pointermove", onMove);
    return () => {
      document.removeEventListener("pointermove", onMove);
      stay();
    };
  }, [preview, isMobile]);
  // A song dragged from the library: the sets to drop it on (issue #330), whatever the panel showed;
  // what it asks after the drop (share or move a song) outlives the drag.
  const setDrop = useSetDrop();
  const dragging = setDrop.dragging;
  const shown: Section = dragging ? "sets" : (preview ?? panel);
  const titles = useSectionTitles();
  const pick = (picked: Section) => {
    setPanel(picked);
    setPreview(null);
    if (!isMobile && !open) setOpen(true);
  };
  // Closed, the rail's item for where you are opens the panel on it - the set's songs, not the sets - and stays on the page (issue #1002).
  const reopens = !isMobile && !open ? section : null;
  const [reopened, setReopened] = useState(0);
  const reopen = (here: Section) => {
    setReopened((times) => times + 1);
    pick(here);
  };
  // Its own close button (issue #960): on a phone the whole menu, elsewhere the panel, the rail staying.
  const close = () => {
    setPreview(null);
    if (isMobile) setOpenMobile(false);
    else setOpen(false);
  };
  const content = (
    <PanelCloseContext.Provider value={close}>
    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col" aria-label={t("nav.panel", { section: titles[shown] })} data-testid="sidebar-panel" data-section={shown} onPointerMove={(event) => void (within.current = event.nativeEvent)}>
      <SectionPanel key={reopened} panel={shown} title={titles[shown]} pathname={pathname} fromSongbook={fromSongbook} teams={teams} songbooks={songbooks} setlists={setlists} setDrop={setDrop} groups={groups} phone={isMobile} onPick={pick} />
      {setDrop.dialog}
    </section>
    </PanelCloseContext.Provider>
  );
  const rail = <Rail session={session} groups={groups} panel={shown} pathname={pathname} phone={isMobile} onPick={pick} reopens={reopens} onReopen={reopen} onPreview={isMobile ? undefined : setPreview} />;

  const panelOpen = open || dragging;
  // The panel hidden: one pointed at shows over the page; unpinned, always.
  const overlay = !isMobile && (panelOpen ? floating : preview !== null);
  // Over the page (issue #1000): touching the page closes it, and still does what it does there.
  // Menus and dialogs, the panel's too, are drawn outside the page; the header's button closes it itself.
  const floatingOpen = floating && open;
  useEffect(() => {
    if (!floatingOpen) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest('[data-slot="sidebar-wrapper"]') || box.current?.contains(target) || target.closest('[data-slot="sidebar-trigger"]')) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [floatingOpen, setOpen]);
  // A song opened from it: there to be read, so it closes. A set or a songbook lists its songs in it.
  const lastPage = useRef(pathname);
  useEffect(() => {
    if (lastPage.current === pathname) return;
    lastPage.current = pathname;
    if (floating && SONG_PAGE.test(pathname)) setOpen(false);
  }, [pathname, floating, setOpen]);
  // Leaving the overlay, the hidden panel is already closed: no width to slide back from, or the page jumps (issue #674).
  const wasOverlay = useRef(false);
  const fromOverlay = wasOverlay.current && !overlay;
  useEffect(() => {
    wasOverlay.current = overlay;
  });

  if (isMobile) {
    return (
      // Enough of the page left beside it to see it's over the page, and to tap to close it (issue #960).
      <Sidebar className="w-[min(24rem,calc(100vw-4.5rem))]">
        <div className="app-tint bg-app-panel flex h-full min-h-0">
          {rail}
          {/* Clear of a phone's home bar and rounded corners. */}
          <div className="flex min-w-0 flex-1 flex-col pb-[max(0.75rem,env(safe-area-inset-bottom))]">{content}</div>
        </div>
      </Sidebar>
    );
  }
  return (
    <div
      data-slot="sidebar"
      data-state={state}
      ref={box}
      // Over the page while a panel shows over it.
      className={cn("group/sidebar sticky top-0 hidden h-screen shrink-0 self-start border-r app-tint bg-app-panel md:flex", overlay && "z-40")}
    >
      {rail}
      <div
        className={cn(overlay ? "absolute top-0 left-full z-40 h-full w-72 border-r bg-app-panel shadow-lg" : "overflow-hidden", !overlay && !fromOverlay && "transition-[width] duration-200 ease-linear", !overlay && (panelOpen ? "w-72" : "w-0"), !overlay && !panelOpen && "sidebar-pinned:w-72")}
        aria-hidden={!panelOpen && !overlay}
        inert={!panelOpen && !overlay}
        data-testid={overlay ? "sidebar-overlay" : undefined}
      >
        <div className="flex h-full w-72 flex-col">{content}</div>
      </div>
      <SidebarRail />
    </div>
  );
}

/** Each panel's name, as its rail item says it. */
function useSectionTitles(): Record<Section, string> {
  const { t } = useTranslation();
  return {
    library: t("nav.library"),
    sets: t("nav.sets"),
    songbooks: t("nav.songbooks"),
    community: t("nav.community"),
    teams: t("nav.teams"),
    people: t("nav.people"),
    tools: t("nav.tools"),
    screens: t("nav.screens"),
    review: t("nav.review"),
  };
}

/** A rail item's look: its icon over its name - the name left out when the screen is short or very narrow (rail-compact). */
const railItemClass = (active: boolean) =>
  cn(
    "flex w-full shrink-0 flex-col items-center gap-0.5 rounded-md px-0.5 py-1 text-center text-[0.625rem] leading-tight text-sidebar-foreground/80 outline-none select-none [-webkit-touch-callout:none] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring rail-compact:size-[2.125rem] rail-compact:justify-center rail-compact:p-0 [&>svg]:size-5 rail-compact:[&>svg]:size-4",
    active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
  );

/**
 * One item of the rail: its icon and its name. The name is also its
 * tooltip, for when the name is left out - pointed at, or held on a touch
 * screen (a hold doesn't follow the link). Pointed at a moment with a mouse,
 * it shows its panel (`preview`); a pinned one is unpinned from its menu
 * (right click, or held).
 */
function RailItem({
  label,
  name = label,
  icon,
  active,
  element,
  pinned,
  preview,
  onPreview,
  iconsOnly,
}: {
  label: string;
  /** What a screen reader says, when it's more than the label. */
  name?: string;
  icon: ReactNode;
  active: boolean;
  element: ReactElement<Record<string, unknown>>;
  pinned?: RailPin;
  preview?: Section;
  onPreview?: (section: Section) => void;
  /** Whether its name is left out: only then does a tooltip say it. */
  iconsOnly: () => boolean;
}) {
  const { t } = useTranslation();
  const [tip, setTip] = useState(false);
  const [menu, setMenu] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const release = () => clearTimeout(timer.current);
  const item = (
    <Tooltip open={tip && !menu && iconsOnly()} onOpenChange={setTip}>
      <TooltipTrigger
        render={element}
        aria-label={name}
        data-active={active}
        data-pinned={pinned ? true : undefined}
        // Pinned: under its group, a line down its side (issue #672).
        className={cn(railItemClass(active), pinned && "relative before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-sidebar-border rail-compact:before:inset-y-1")}
        onPointerDown={(event) => {
          held.current = false;
          if (event.pointerType !== "touch") return;
          timer.current = setTimeout(() => {
            held.current = true;
            if (pinned) setMenu(true);
            else setTip(true);
          }, 450);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse" || !preview || !onPreview) return;
          hover.current = setTimeout(() => onPreview(preview), 250);
        }}
        onPointerLeave={() => {
          release();
          clearTimeout(hover.current);
        }}
        onContextMenu={(event) => {
          if (held.current || pinned) event.preventDefault();
          if (pinned) setMenu(true);
        }}
        onClickCapture={(event) => {
          clearTimeout(hover.current);
          if (!held.current) return;
          held.current = false;
          event.preventDefault();
          event.stopPropagation();
          setTimeout(() => setTip(false), 1200);
        }}
      >
        {icon}
        <span className="w-full hyphens-auto break-words rail-compact:sr-only">{label}</span>
      </TooltipTrigger>
      <TooltipContent side="right" className="pointer-events-none">
        {label}
      </TooltipContent>
    </Tooltip>
  );
  if (!pinned) return item;
  return (
    <div className="relative flex w-full shrink-0 justify-center">
      {item}
      <DropdownMenu open={menu} onOpenChange={setMenu}>
        <DropdownMenuTrigger nativeButton={false} render={<span aria-hidden className="pointer-events-none absolute inset-0" />} />
        <DropdownMenuContent side="right" align="start">
          <DropdownMenuItem onClick={() => togglePin(pinned)} data-testid="rail-unpin">
            <PinOff />
            {t("nav.unpinFromRail")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/**
 * The metronome on the rail (issue #1010): not a place to go to but its
 * controls, opened beside it over whichever page you're on. Its icon flashes
 * with the beat, whatever started it.
 */
function RailMetronome({ active, phone, iconsOnly }: { active: boolean; phone: boolean; iconsOnly: () => boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { playing, settings } = useMetronome();
  const beat = useMetronomeBeat();
  const flash = playing && beat ? (beat.beat === 0 ? "bg-primary text-primary-foreground ring-primary" : "bg-primary/30 ring-primary/30") : "ring-transparent";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <RailItem
        label={t("metronome.title")}
        name={playing ? t("metronome.playing", { tempo: settings.tempo }) : undefined}
        icon={<Metronome className={cn("rounded-xs ring-3 transition-colors duration-75", flash)} />}
        active={active || open}
        element={<PopoverTrigger data-testid="rail-metronome" data-playing={playing || undefined} />}
        iconsOnly={iconsOnly}
      />
      <PopoverContent side={phone ? "bottom" : "right"} align="start" sideOffset={8} className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3" data-testid="metronome-panel">
        <MetronomePanel onLeave={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The rail (issues #668, #672): the app switcher on top (the app's logo),
 * the app's groups with what's pinned beside them, and one's account at the
 * bottom. Never scrolled: named while it all fits, else icons alone. On a
 * phone an item with a panel only switches the panel beside it; on a wider
 * screen it goes to its page too.
 */
function Rail({
  session,
  groups,
  panel,
  pathname,
  phone,
  onPick,
  reopens,
  onReopen,
  onPreview,
}: {
  session: AppSession;
  groups: RailGroup[];
  panel: Section;
  pathname: string;
  phone: boolean;
  onPick: (section: Section) => void;
  /** The panel closed: the section of the page you're on, opened again by its item. */
  reopens: Section | null;
  onReopen: (section: Section) => void;
  onPreview?: (section: Section) => void;
}) {
  const { t } = useTranslation();
  const pins = railPins.use();
  // Never scrolled (issue #668): named while every item fits, else icons alone. The height the names need is
  // kept, to bring them back once the screen has room again.
  const items = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const needed = useRef(0);
  useEffect(() => {
    const el = items.current;
    if (!el) return;
    const fit = () => {
      if (!compact) {
        if (el.scrollHeight > el.clientHeight + 1) {
          needed.current = el.scrollHeight;
          setCompact(true);
        }
      } else if (needed.current && el.clientHeight >= needed.current) setCompact(false);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [compact]);
  // Pins change what must fit: measure again with names.
  useEffect(() => {
    needed.current = 0;
    setCompact(false);
  }, [pins.length]);
  const iconsOnly = () => compact || window.matchMedia("(max-width: 359px)").matches;
  const pinnedEntries = (group: RailGroup) => group.entries.filter((entry) => entry.pin && pins.includes(entry.pin));
  // What's marked: the panel's owner - a pinned entry for its own panel, else its group - or a pinned page you're on.
  const owner = groups.find((group) => group.panel === panel)?.id ?? groups.find((group) => group.entries.some((entry) => entry.panel === panel))?.id;
  const ownerGroup = groups.find((group) => group.id === owner);
  const marked = (() => {
    const entry = ownerGroup?.entries.find((e) => e.panel === panel) ?? ownerGroup?.entries.find((e) => e.here && !e.panel);
    return entry?.pin && pins.includes(entry.pin) ? entry.id : owner;
  })();
  // A group is where you are for its own panel, and for an entry's that isn't on the rail itself.
  const isHere = (group: RailGroup) => reopens !== null && (group.panel === reopens || group.entries.some((entry) => entry.panel === reopens && !(entry.pin && pins.includes(entry.pin))));
  const follow = (event: MouseEvent, here: boolean, panelOf: Section | undefined) => {
    // In a new tab: the link as it is.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (here && reopens) {
      event.preventDefault();
      onReopen(reopens);
    } else if (panelOf) onPick(panelOf);
  };
  const groupItem = (group: RailGroup) => {
    const panelOf = group.panel;
    const element =
      panelOf && (phone || !group.link) ? (
        <button type="button" onClick={() => (isHere(group) && reopens ? onReopen(reopens) : onPick(panelOf))} data-testid={group.testId} />
      ) : (
        <Link {...(group.link as LinkProps)} onClick={(event) => follow(event, isHere(group), panelOf)} data-testid={group.testId} />
      );
    const active = group.id === "calendar" ? pathname === "/calendar" : marked === group.id;
    return <RailItem key={group.id} label={group.label} icon={group.icon} active={active} element={element} preview={panelOf} onPreview={onPreview} iconsOnly={iconsOnly} />;
  };
  const entryItem = (group: RailGroup, entry: RailEntry) => {
    const panelOf = entry.panel ?? group.panel;
    const element =
      phone && entry.panel ? (
        <button type="button" onClick={() => onPick(entry.panel as Section)} data-testid={entry.testId} />
      ) : (
        <Link {...entry.link} onClick={(event) => follow(event, !!entry.panel && entry.panel === reopens, panelOf)} data-testid={entry.testId} />
      );
    return <RailItem key={entry.id} label={entry.label} icon={entry.icon} active={marked === entry.id || (!entry.panel && entry.here)} element={element} pinned={entry.pin} preview={panelOf} onPreview={onPreview} iconsOnly={iconsOnly} />;
  };
  return (
    <nav className="bg-app-rail flex h-full w-[4.75rem] shrink-0 flex-col border-r rail-compact:w-12" aria-label={t("nav.rail")} data-testid="sidebar-rail" data-rail-compact={compact || undefined}>
      {/* The other apps (issue #552): the app's logo opens them (issue #668). */}
      <div className="flex shrink-0 justify-center px-1 pt-3 pb-3 rail-compact:pt-2 rail-compact:pb-1">
        <AppSwitcher current="songverse" api={apiClient} admin={session.isGlobalAdmin} home="/library" />
      </div>
      <div ref={items} className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-hidden px-1 rail-compact:gap-0" data-testid="sidebar-rail-items">
        {groups.map((group) => (
          <Fragment key={group.id}>
            {/* Review apart, at the bottom, then Admin. */}
            {group.id === "review" ? <div className="mt-auto" /> : null}
            {groupItem(group)}
            {pinnedEntries(group).map((entry) => entryItem(group, entry))}
            {group.id === "tools" ? <RailMetronome active={pathname === "/metronome"} phone={phone} iconsOnly={iconsOnly} /> : null}
          </Fragment>
        ))}
        {/* Oneverse's, for every app (issue #850). A global admin reviews too, so it sits under Review. */}
        {session.isGlobalAdmin ? <RailItem label={t("nav.admin")} icon={<ShieldCheck />} active={false} element={<a href={`${oneverseUrl()}/admin`} data-testid="rail-admin" />} iconsOnly={iconsOnly} /> : null}
      </div>
      {/* One's account, always in sight at the foot, clear of a phone's home bar and rounded corners. */}
      <div className="flex shrink-0 justify-center border-t pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] rail-compact:pt-1.5 max-md:pb-[max(1rem,env(safe-area-inset-bottom))]">
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="account-menu" aria-label={session.displayName} />}>
            <Avatar className="size-8">
              {session.avatarUrl ? <AvatarImage src={sizedAvatarUrl(session.avatarUrl, 32)} alt="" /> : null}
              <AvatarFallback className="text-xs">{initials(session.displayName)}</AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <AccountMenuContent session={session} side={phone ? "top" : "right"} align={phone ? "start" : "end"} />
        </DropdownMenu>
      </div>
    </nav>
  );
}

/** Pins an entry to the rail, or takes it off (issue #672). */
function PinButton({ pin, label }: { pin: RailPin; label: string }) {
  const { t } = useTranslation();
  const pinned = railPins.use().includes(pin);
  const name = t(pinned ? "nav.unpin" : "nav.pin", { name: label });
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={name}
      title={name}
      onClick={() => togglePin(pin)}
      data-testid={`pin-${pin}`}
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-3.5", pinned && "text-primary")}
    >
      <Pin className={cn(pinned && "fill-current")} />
    </button>
  );
}

/** Sets as places to drop a song dragged from the library (issue #330). */
type SetDrop = ReturnType<typeof useSetDrop>;

/** Where a panel of one of a group's entries goes back to (Teams to Community…), unless it's pinned on its own. */
function useBackTo(groups: RailGroup[], section: Section, onPick: (section: Section) => void): { to: string; onBack: () => void } | undefined {
  const pins = railPins.use();
  const group = groups.find((g) => g.entries.some((entry) => entry.panel === section));
  const entry = group?.entries.find((e) => e.panel === section);
  if (!group?.panel || !entry || (entry.pin && pins.includes(entry.pin))) return undefined;
  const to = group.panel;
  return { to: group.label, onBack: () => onPick(to) };
}

/** What the panel lists for a section. */
function SectionPanel({
  panel,
  title,
  pathname,
  fromSongbook,
  teams,
  songbooks,
  setlists,
  setDrop,
  groups,
  phone,
  onPick,
}: {
  panel: Section;
  title: string;
  pathname: string;
  fromSongbook: string | undefined;
  teams: TeamSummary[];
  songbooks: SongbookSummary[];
  setlists: SetlistSummary[];
  setDrop: SetDrop;
  groups: RailGroup[];
  phone: boolean;
  onPick: (section: Section) => void;
}) {
  const { t } = useTranslation();
  const back = useBackTo(groups, panel, onPick);
  const group = groups.find((g) => g.panel === panel);
  return (
    <>
    {panel === "library" ? <LibraryPanel title={title} pathname={pathname} songbooks={group?.entries ?? []} songbookCount={songbooks.length} phone={phone} onPick={onPick} /> : null}
    {panel === "sets" ? <SetsPanel title={title} pathname={pathname} setlists={setlists} setDrop={setDrop} /> : null}
    {panel === "songbooks" ? <SongbooksPanel title={title} pathname={pathname} songbooks={songbooks} fromSongbook={fromSongbook} back={back} /> : null}
    {panel === "teams" ? <TeamsPanel title={title} pathname={pathname} teams={teams} back={back} /> : null}
    {panel === "people" ? <PeoplePanel title={title} back={back} /> : null}
    {(panel === "community" || panel === "tools" || panel === "screens") && group ? <GroupPanel title={title} group={group} phone={phone} onPick={onPick} /> : null}
    {panel === "review" ? <LinksPanel title={title} pathname={pathname} links={[{ to: "/review", label: t("nav.review"), icon: <ClipboardCheck /> }]} /> : null}
    </>
  );
}

/**
 * A group's panel (issue #672: Community, Tools, Screens): what it holds,
 * each with its pin. One with a panel of its own (Teams, People) opens it on
 * a phone; elsewhere each goes to its page.
 */
function GroupPanel({ title, group, phone, onPick }: { title: string; group: RailGroup; phone: boolean; onPick: (section: Section) => void }) {
  return (
    <>
      <PanelHeader title={title} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul data-testid="sidebar-group-entries">
          {group.entries.map((entry) => (
            <EntryRow key={entry.id} entry={entry} phone={phone} onPick={onPick} />
          ))}
        </ul>
      </div>
    </>
  );
}

/** One entry of a group, in its panel: a link to its page (or, on a phone, its own panel), and its pin. */
function EntryRow({ entry, phone, onPick, count }: { entry: RailEntry; phone: boolean; onPick: (section: Section) => void; count?: number }) {
  const ownPanel = entry.panel;
  return (
    <PanelRow icon={entry.icon} label={entry.label} count={count} active={entry.here} after={entry.pin ? <PinButton pin={entry.pin} label={entry.label} /> : undefined}>
      {(className, content) =>
        phone && ownPanel ? (
          <button type="button" className={cn(className, "text-left")} onClick={() => onPick(ownPanel)} data-testid={`panel-${entry.id}`}>
            {content}
          </button>
        ) : (
          <Link {...entry.link} className={className} aria-current={entry.here ? "page" : undefined} onClick={() => ownPanel && onPick(ownPanel)} data-testid={`panel-${entry.id}`}>
            {content}
          </Link>
        )
      }
    </PanelRow>
  );
}

/** The section a page belongs to - a song opened from a songbook, the songbook - and its name. */
function useSidebarSection(): { section: Section | null; fromSongbook: string | undefined; pathname: string } {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const fromSongbook = useRouterState({ select: (s) => (s.location.pathname.startsWith("/library/") ? (s.location.search as { songbook?: string }).songbook : undefined) });
  return { section: fromSongbook ? "songbooks" : sectionOf(pathname), fromSongbook, pathname };
}

/**
 * The way back from one item's list to its section's lists (issue #668): a
 * button naming where it goes, then what's open - its kind over its name.
 */
function PanelBack({ to, onBack, kind, children }: { to: string; onBack: () => void; kind?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 flex h-8 items-center gap-1 rounded-md pr-2 pl-1 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          aria-label={t("nav.backTo", { list: to })}
          data-testid="sidebar-panel-back"
        >
          <ChevronLeft className="size-4" />
          {to}
        </button>
        <PanelClose />
      </div>
      {kind ? <span className="px-1 text-[0.65rem] font-semibold tracking-wider text-muted-foreground uppercase" data-testid="sidebar-panel-kind">{kind}</span> : null}
      {children}
    </>
  );
}

// --- the panel's parts

/** Closes the panel, or on a phone the menu it's in. */
const PanelCloseContext = createContext<() => void>(() => {});

/** The panel's close button, at its top right whatever it lists (issue #960). */
function PanelClose() {
  const { t } = useTranslation();
  const close = useContext(PanelCloseContext);
  const { isMobile, pinned, setPinned } = useSidebar();
  const closeButton = (
    <button
      type="button"
      onClick={close}
      aria-label={t("nav.closeSidebar")}
      title={t("nav.closeSidebar")}
      data-testid="sidebar-close"
      className="-mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-10 [&>svg]:size-5"
    >
      <X />
    </button>
  );
  if (isMobile) return closeButton;
  // It closes by itself, unless pinned (issue #1000).
  return (
    <span className="flex shrink-0 items-center">
      <button
        type="button"
        onClick={() => setPinned(!pinned)}
        aria-pressed={pinned}
        aria-label={t("nav.keepSidebarOpen")}
        title={t("nav.keepSidebarOpen")}
        data-testid="sidebar-pin"
        className={cn(
          "flex size-8 items-center justify-center rounded-md text-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-10 [&>svg]:size-4.5",
          pinned && "bg-sidebar-accent [&>svg]:fill-current",
        )}
      >
        <Pin />
      </button>
      {closeButton}
    </span>
  );
}

function PanelHeader({
  title,
  filter,
  onFilter,
  back,
  children,
}: {
  title: string;
  filter?: string;
  onFilter?: (value: string) => void;
  /** Back to the group it's in (issue #672: Teams to Community…). */
  back?: { to: string; onBack: () => void };
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex flex-col gap-3 border-b p-3", back && "gap-2")}>
      {back ? <PanelBack to={back.to} onBack={back.onBack} /> : null}
      <div className="flex items-center justify-between gap-2">
        <p className="text-base font-medium text-foreground" data-testid="sidebar-panel-title">{title}</p>
        {back ? null : <PanelClose />}
      </div>
      {onFilter ? <Input value={filter} onChange={(event) => onFilter(event.target.value)} placeholder={t("nav.filter")} aria-label={t("nav.filter")} className="h-8 bg-background" /> : null}
      {children}
    </div>
  );
}

/** What a panel's list can be added to, as its first line (issue #960): a song, a set, a songbook, a team. */
function NewRow({ to, label }: { to: "/sets/new" | "/songbooks/new" | "/teams/new" | "/library/new"; label: string }) {
  const active = useRouterState({ select: (s) => s.location.pathname === to });
  return (
    <ul className="shrink-0 border-b">
      <PanelRow icon={<Plus />} label={label} active={active} testId="sidebar-new">
        {(className, content) => (
          <Link to={to} className={className} aria-current={active ? "page" : undefined}>
            {content}
          </Link>
        )}
      </PanelRow>
    </ul>
  );
}

/** One entry of the panel's list: a title, and a line under it. */
function PanelEntry({
  active,
  title,
  detail,
  played,
  leading,
  now,
  sortable,
  trailing,
  drop,
  menu,
  children,
}: {
  active: boolean;
  /** Its key in the list's right-click menu (issue #942). */
  menu?: string;
  /** A set, while a song is dragged from the library (issue #330): whether it takes it. */
  drop?: SetDropTarget;
  title: string;
  detail?: string | null;
  played?: string | null;
  leading?: ReactNode;
  /** The song playing in Live (issue #199): marked, beyond the page you're on. */
  now?: string | null;
  /** Dragged to another place (issue #199): the list item's ref and style, and the handle. */
  sortable?: { ref: (node: HTMLElement | null) => void; handle: ReactNode; dragging: boolean };
  /** On its right, beside the link (issue #199): a set song's details and transition. */
  trailing?: ReactNode;
  children: (className: string, content: ReactNode) => ReactNode;
}) {
  const { t } = useTranslation();
  const text = (
    <>
      <span className="flex items-center gap-1">
        {now ? (
          <span className="shrink-0 rounded-sm bg-primary px-1 text-[0.65rem] font-semibold tracking-wide text-primary-foreground uppercase" data-testid="sidebar-now">
            {now}
          </span>
        ) : null}
        <span className="truncate">{title}</span>
        {drop?.state === "in" ? <Check className="size-3.5 shrink-0 text-primary" aria-label={t("sets.addToSet.inIt")} /> : null}
        {/* Played in Live (issue #153). */}
        {played ? <Check className="size-3.5 shrink-0 text-muted-foreground" aria-label={played} data-testid="sidebar-played" /> : null}
      </span>
      {detail ? <span className="truncate text-xs font-normal text-muted-foreground">{detail}</span> : null}
    </>
  );
  const link = (
      children(
        cn(
          "flex gap-0.5 border-b px-3 py-2.5 text-sm leading-tight outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:bg-sidebar-accent",
          leading ? "flex-row items-center gap-2.5" : "flex-col",
          active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
          // Played (issue #199): still there, in its place, but quieter.
          played && !active && "text-muted-foreground",
          // The song playing: a bar down its side.
          now && "border-l-4 border-l-primary pl-2",
          (sortable || trailing) && "min-w-0 flex-1",
        ),
        // A team's or a songbook's avatar beside it (issue #161).
        leading ? (
          <>
            {leading}
            <span className="flex min-w-0 flex-col gap-0.5">{text}</span>
          </>
        ) : (
          text
        ),
      )
  );
  const row = menu ? menuRow(menu) : undefined;
  if (drop)
    return (
      <li
        {...row}
        {...drop.props}
        data-drop-state={drop.state}
        className={cn(
          "border border-dashed border-transparent [&_*]:pointer-events-none",
          drop.state === "addable" && "border-sidebar-border",
          drop.over && "border-primary bg-sidebar-accent",
          (drop.state === "refused" || drop.state === "loading") && "opacity-50",
        )}
      >
        {link}
      </li>
    );
  if (!sortable && !trailing) return <li {...row}>{link}</li>;
  return (
    <li ref={sortable?.ref} {...row} className={cn("flex items-stretch bg-sidebar", sortable?.dragging && "relative z-10 shadow-md")} data-testid="sidebar-set-song">
      {link}
      {trailing ? <div className={cn("flex shrink-0 items-center gap-1 border-b pr-1 pl-0.5", active && "bg-sidebar-accent")}>{trailing}</div> : null}
      {sortable?.handle}
    </li>
  );
}

function PanelList({ children, empty }: { children: ReactNode[]; empty?: string }) {
  const { t } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const list = useRef<HTMLDivElement>(null);
  // What you're viewing stays in sight in a long list.
  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname, children.length]);
  return (
    <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
      {children.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{empty ?? t("nav.nothingMatches")}</p> : <ul data-testid="sidebar-panel-list">{children}</ul>}
    </div>
  );
}

const PAGE_SIZE = 50;
/** The most songs listed under "In the lyrics" in the Songs panel (issue #424). */
const LYRICS_IN_PANEL = 10;

/**
 * Library's panel (issue #668): its lists - Songs, Favorites, Artists,
 * Progressions, one's smart lists, Requests, the bin - with how many each
 * holds. On a song, the list it was opened from instead, with the way
 * back to these.
 */
function LibraryPanel({ title, pathname, songbooks, songbookCount, phone, onPick }: { title: string; pathname: string; songbooks: RailEntry[]; songbookCount: number; phone: boolean; onPick: (section: Section) => void }) {
  const onSong = /^\/library\/(?!(new|songs|artists|tags|requests|progressions|bin)(\/|$))[^/]+/.test(pathname);
  const [listing, setListing] = useState(false);
  useEffect(() => setListing(false), [pathname]);
  if (onSong && !listing) return <SongListPanel library={title} pathname={pathname} onBack={() => setListing(true)} />;
  return <LibraryListsPanel title={title} pathname={pathname} songbooks={songbooks} songbookCount={songbookCount} phone={phone} onPick={onPick} />;
}

/** One line of a panel's own lists (Library's, Quick selection): its icon, its name, how many it holds - or, a song dragged, whether it takes it. */
function PanelRow({
  icon,
  label,
  count,
  active,
  drop,
  testId,
  after,
  children,
}: {
  icon: ReactNode;
  label: string;
  count?: number;
  active: boolean;
  drop?: SetDropTarget;
  testId?: string;
  /** Beside it, on its right (issue #672: its pin). */
  after?: ReactNode;
  children: (className: string, content: ReactNode) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  return (
    <li
      {...drop?.props}
      data-drop-state={drop?.state}
      data-testid={testId}
      className={cn(
        after && "flex items-center pr-1",
        drop && "border border-dashed border-transparent [&_*]:pointer-events-none",
        drop?.state === "addable" && "border-sidebar-border",
        drop?.over && "border-primary bg-sidebar-accent",
        (drop?.state === "refused" || drop?.state === "loading") && "opacity-50",
      )}
    >
      {children(
        cn(
          "flex h-10 items-center gap-2.5 px-3 text-sm outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:bg-sidebar-accent [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground",
          active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
          after && "min-w-0 flex-1 rounded-md",
        ),
        <>
          {icon}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {drop?.state === "in" ? (
            <Check className="text-primary" aria-label={t("sets.addToSet.inIt")} />
          ) : count ? (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums" data-testid="sidebar-count">
              {count.toLocaleString(i18n.language)}
            </span>
          ) : null}
        </>,
      )}
      {after}
    </li>
  );
}

function LibraryListsPanel({ title, pathname, songbooks, songbookCount, phone, onPick }: { title: string; pathname: string; songbooks: RailEntry[]; songbookCount: number; phone: boolean; onPick: (section: Section) => void }) {
  const { t } = useTranslation();
  const smartLists = useSmartLists();
  const counts = useLibraryCounts(pathname);
  const requests = useSongRequestCount(pathname);
  const listId = useRouterState({ select: (s) => (s.location.search as { list?: string }).list });
  const favorites = useRouterState({ select: (s) => !!(s.location.search as { favorites?: boolean }).favorites });
  const onSongs = pathname === "/library/songs";
  const row = (key: string, icon: ReactNode, label: string, active: boolean, link: LinkProps, count?: number) => (
    <PanelRow key={key} icon={icon} label={label} count={count} active={active}>
      {(className, content) => (
        <Link {...link} className={className} aria-current={active ? "page" : undefined}>
          {content}
        </Link>
      )}
    </PanelRow>
  );
  return (
    <>
      <PanelHeader title={title} />
      <NewRow to="/library/new" label={t("songEditor.createTitle")} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul data-testid="library-sections">
          {row("home", <LayoutDashboard />, t("nav.libraryHome"), pathname === "/library", { to: "/library" })}
          {/* Songs (the whole list), favorites, artists, and the user's smart lists (issues #58, #81). */}
          {row("songs", <Music />, t("nav.songs"), onSongs && !listId && !favorites, { to: "/library/songs" }, counts?.songs)}
          {row("favorites", <Star />, t("library.home.favorites"), onSongs && favorites, { to: "/library/songs", search: { favorites: true } }, counts?.favorites)}
          {row("artists", <MicVocal />, t("nav.artists"), pathname.startsWith("/library/artists"), { to: "/library/artists" }, counts?.artists)}
          {/* Songs by theme, season, occasion and genre (issue #1021). */}
          {row("tags", <Tags />, t("nav.tags"), pathname === "/library/tags", { to: "/library/tags" })}
          {/* Songs by chord progression (issue #204). */}
          {row("progressions", <Waypoints />, t("nav.progressions"), pathname === "/library/progressions", { to: "/library/progressions" })}
          {smartLists.map((list) => row(list.id, <ListFilter />, list.name, onSongs && listId === list.id, { to: "/library/songs", search: smartListSearch(list) }))}
          {/* Songs asked for one's teams and organisations (issue #644), with how many wait for one. */}
          {row("requests", <HandHelping />, t("requests.nav"), pathname === "/library/requests", { to: "/library/requests" }, requests)}
          {/* Deleted songs, for 30 days (issue #340). */}
          {row("bin", <Trash2 />, t("bin.open"), pathname === "/library/bin", { to: "/library/bin" }, counts?.bin)}
        </ul>
        {/* Songbooks, in the Library (issue #672). */}
        <ul className="border-t" data-testid="library-groups">
          {songbooks.map((entry) => (
            <EntryRow key={entry.id} entry={entry} phone={phone} onPick={onPick} count={songbookCount} />
          ))}
        </ul>
      </div>
    </>
  );
}

/**
 * The list a song was opened from (issue #80): Songs as it was searched,
 * filtered and sorted - your favorites, a smart list, an artist's songs -
 * carried in the song's address as `from` (the list's own search).
 */
function SongListPanel({ library, pathname, onBack }: { library: string; pathname: string; onBack: () => void }) {

  const { t } = useTranslation();
  const smartLists = useSmartLists();
  const from = useRouterState({ select: (s) => (s.location.search as { from?: string }).from ?? "" });
  const source = parseLibrarySearch(Object.fromEntries(new URLSearchParams(from)));
  const list = source.list ? smartLists.find((candidate) => candidate.id === source.list) : undefined;
  const title = list?.name ?? (source.favorites ? t("library.home.favorites") : source.artist ? t("library.byArtist", { name: source.artist }) : t("nav.songs"));
  const [filter, setFilter] = useState("");
  const [songs, setSongs] = useState<SongVersionSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const base: ListSongVersionsQuery = { ...filtersOf(source), ...(source.favorites && { favorites: true }) };
  // The filter searches as the Library does (issue #424): names, misspellings, CCLI and songbook numbers ("JEMK 167"),
  // with the number shown on each song found by one; then the words, below.
  const typed = filter.trim();
  const byNumber = songbookReferences(typed).length > 0;
  // A number is looked for on its own: run on after the list's own search ("Aardvark JEM 42"), it'd read as a songbook named so.
  const query = JSON.stringify({ ...base, q: (byNumber ? typed : [base.q, typed].filter(Boolean).join(" ")) || undefined, ...(byNumber && { references: true }) });
  const lyricsTerms = typed ? parseLyricsQuery(typed) : null;
  const lyricsQuery = lyricsTerms ? JSON.stringify({ ...base, q: typed, in: "lyrics", sort: "title", dir: "asc", pageSize: LYRICS_IN_PANEL }) : "";
  const [inWords, setInWords] = useState<SongVersionSummary[]>([]);
  useEffect(() => {
    setInWords([]);
    if (!lyricsQuery) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      apiClient
        .listSongVersions(JSON.parse(lyricsQuery))
        .then((result) => !cancelled && setInWords(result.items.filter((song) => song.lyricsMatch)))
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lyricsQuery]);
  const listedIds = new Set(songs.map((song) => song.id));
  const wordsOnly = inWords.filter((song) => !listedIds.has(song.id));

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      apiClient
        .listSongVersions({ ...JSON.parse(query), page, pageSize: PAGE_SIZE })
        .then((result) => {
          if (cancelled) return;
          setFailed(false);
          setTotal(result.total);
          setSongs((before) => (page === 1 ? result.items : [...before, ...result.items]));
        })
        .catch(() => !cancelled && setFailed(true));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, page]);
  useEffect(() => setPage(1), [query]);
  const menu = useSongMenu({
    onDeleted: (id) => {
      const without = (listed: SongVersionSummary[]) => listed.filter((song) => song.id !== id);
      setSongs(without);
      setInWords(without);
      setTotal((count) => count - 1);
    },
  });

  return (
    <>
      <div className="flex flex-col gap-2 border-b p-3">
        <PanelBack to={library} onBack={onBack}>
          {/* The list itself, as it was. */}
          <Link
            to="/library/songs"
            search={parseLibrarySearch(Object.fromEntries(new URLSearchParams(from)))}
            className="truncate rounded-md px-1 py-0.5 text-base font-medium text-foreground hover:bg-sidebar-accent"
            data-testid="sidebar-panel-title"
          >
            {title}
          </Link>
        </PanelBack>
        <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("nav.filter")} aria-label={t("nav.filter")} className="h-8 bg-background" />
      </div>
      {failed && songs.length === 0 ? (
        <p className="p-3 text-sm text-muted-foreground">{t("nav.listUnavailable")}</p>
      ) : (
        <RowMenu
          testId="song-menu"
          items={(id, at) => {
            const song = [...songs, ...wordsOnly].find((one) => one.id === id);
            return song ? menu.items(song, { to: "/library/$songVersionId", params: { songVersionId: id }, search: from ? { from } : {} }, at) : null;
          }}
        >
        <PanelList>
          {[
            ...songs.map((song) => (
              <PanelEntry
                key={song.id}
                menu={song.id}
                active={pathname === `/library/${song.id}` || pathname.startsWith(`/library/${song.id}/`)}
                title={song.title}
                detail={[byNumber ? song.songbookReferences?.[0] : null, songCredit(song)].filter(Boolean).join(" · ")}
              >
                {(className, content) => (
                  <Link to="/library/$songVersionId" params={{ songVersionId: song.id }} search={from ? { from } : {}} className={className}>
                    {content}
                  </Link>
                )}
              </PanelEntry>
            )),
            ...(songs.length < total
              ? [
                  <li key="more">
                    <button type="button" className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-sidebar-accent" onClick={() => setPage(page + 1)}>
                      {t("nav.showMore")}
                    </button>
                  </li>,
                ]
              : []),
            // Songs with the words typed (issue #424), as the Library's "In the lyrics", each with its line.
            ...(wordsOnly.length > 0
              ? [
                  <li key="in-words" className="flex items-center gap-1.5 px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground" data-testid="sidebar-songs-in-lyrics">
                    <Quote className="size-3.5" aria-hidden />
                    {t("search.lyrics")}
                  </li>,
                  ...wordsOnly.map((song) => (
                    <PanelEntry key={`words-${song.id}`} menu={song.id} active={pathname === `/library/${song.id}`} title={song.title} detail={song.lyricsMatch?.text}>
                      {(className, content) => (
                        <Link to="/library/$songVersionId" params={{ songVersionId: song.id }} search={from ? { from } : {}} className={className}>
                          {content}
                        </Link>
                      )}
                    </PanelEntry>
                  )),
                ]
              : []),
          ]}
        </PanelList>
        </RowMenu>
      )}
      {menu.dialogs}
    </>
  );
}

function SetsPanel({ title, pathname, setlists, setDrop }: { title: string; pathname: string; setlists: SetlistSummary[]; setDrop: SetDrop }) {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState("");
  const quick = useQuickSelection();
  const menu = useSetMenu();
  // In a set (its page, or one of its songs): the panel lists its songs; back to the sets from there.
  const openSet = /^\/sets\/(?!new$|current$)([^/]+)/.exec(pathname)?.[1] ?? null;
  const [listingSets, setListingSets] = useState(false);
  useEffect(() => setListingSets(false), [pathname]);
  if (openSet && !listingSets && !setDrop.dragging) return <SetSongsPanel setId={openSet} pathname={pathname} sets={title} onBack={() => setListingSets(true)} />;
  // Upcoming and undated sets (the API's order); past ones are on the Sets page. A team's event sets only for dates you signed up for (issue #235).
  const sidebarSets = setlists.filter((set) => setListing(set) === "sidebar");
  const shown = sidebarSets.filter((set) => fold(setlistTitle(set, t, i18n.language)).includes(fold(filter.trim())));
  const quickShown = !filter && (!!quick?.songs.length || setDrop.dragging || pathname === "/quick-selection");
  return (
    <>
      <PanelHeader title={title} filter={filter} onFilter={setFilter}>
        {setDrop.dragging ? (
          <p className="text-xs text-muted-foreground" data-testid="set-drop-hint">
            {t("sets.dropOnSet.title")}
          </p>
        ) : null}
      </PanelHeader>
      <NewRow to="/sets/new" label={t("sets.newSet")} />
      <RowMenu
        testId="set-menu"
        items={(id) => {
          const set = shown.find((one) => one.id === id);
          return set ? menu.items(set) : null;
        }}
      >
      <PanelList empty={filter ? undefined : t("sets.noSetsYet")}>
        {[
          // The Quick selection (issue #334), once it holds songs - or to drop one on.
          ...(quickShown
            ? [
                <PanelRow key="quick-selection" icon={<ListChecks />} label={t("quickSelection.title")} count={quick?.songs.length ?? 0} active={pathname === "/quick-selection"} drop={setDrop.quickTarget()} testId="sidebar-quick-selection">
                  {(className, content) => (
                    <Link to="/quick-selection" className={cn(className, "border-b")} aria-current={pathname === "/quick-selection" ? "page" : undefined}>
                      {content}
                    </Link>
                  )}
                </PanelRow>,
              ]
            : []),
          ...shown.map((set) => (
            <PanelEntry
              key={set.id}
              menu={set.id}
              active={pathname === `/sets/${set.id}` || pathname.startsWith(`/sets/${set.id}/`)}
              title={setlistTitle(set, t, i18n.language)}
              // Its songs alone (not texts, passages or decks; issue #659).
              detail={[set.teamName ?? (set.isGuest ? set.ownerName : null) ?? t("nav.personal"), t("nav.songCount", { count: set.songCount ?? set.itemCount })].join(" · ")}
              leading={set.eventDate ? <CalendarDays className="size-4 shrink-0 text-muted-foreground" /> : <ClipboardList className="size-4 shrink-0 text-muted-foreground" />}
              drop={setDrop.target(set.id)}
            >
              {(className, content) => (
                <Link to="/sets/$setlistId" params={{ setlistId: set.id }} className={className}>
                  {content}
                </Link>
              )}
            </PanelEntry>
          )),
        ]}
      </PanelList>
      </RowMenu>
      {menu.dialogs}
      {/* Every set, past ones and the archive too, on the Sets page (issue #642). */}
      <Link to="/sets" className="flex h-10 shrink-0 items-center gap-2 border-t px-3 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" data-testid="sidebar-all-sets">
        <ListMusic className="size-4" />
        <span className="flex-1">{t("nav.allSets")}</span>
        <ChevronRight className="size-4" />
      </Link>
    </>
  );
}

/** One set's songs, in order (issue #80): its overview, then each song, the one you're on marked. */
function SetSongsPanel({ setId, pathname, sets, onBack }: { setId: string; pathname: string; sets: string; onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const { mode } = useMode();
  const router = useRouter();
  // Following the leader in a session: the songs they played (issue #200).
  const { progress, shared: playedShared } = useShownSetProgress(setId);
  const [set, setSet] = useState<SetlistDetail | null>(null);
  const [reorderError, setReorderError] = useState<string | null>(null);
  // The operator's view (issue #277): a song opens its slides there, and the one on the screens is the one playing.
  const operating = pathname === `/sets/${setId}/operate`;
  const looked = useRouterState({ select: (s) => (operating ? ((s.location.search as { item?: string }).item ?? null) : null) });
  const sync = useSync();
  const onScreens = operating && sync.setId === setId ? (sync.session?.presenting?.itemId ?? null) : null;
  // The song playing in Live: the one open there (scrolled on into, on a stacked page: issue #214).
  const playing = operating ? onScreens : mode === "live" ? /^\/sets\/[^/]+\/live\/([^/]+)/.exec(pathname)?.[1] ?? null : null;
  const stacked = useStackSegues();

  const details = useSetDetails();
  // What happens after a song (issue #199), chosen from its symbol: shown at once, saved, Live says it.
  async function changeTransition(itemId: string, kind: SetTransitionValue | null) {
    if (!set) return;
    const before = set;
    setSet({ ...set, items: set.items.map((item) => (item.id === itemId ? { ...item, transition: kind } : item)) });
    setReorderError(null);
    try {
      await apiClient.updateSetlistItem(set.id, itemId, { transition: kind });
      await router.invalidate();
    } catch (error) {
      setSet(before);
      setReorderError(error instanceof Error ? error.message : String(error));
    }
  }

  // Moved by its handle (issue #199), in every mode: shown at once, saved, and what's before and after a song follows.
  async function reorder(moved: SetlistDetail, ids: string[]) {
    const before = set;
    setSet(moved);
    setReorderError(null);
    try {
      await apiClient.reorderSetlistItems(moved.id, ids);
      await router.invalidate();
    } catch (error) {
      setSet(before);
      setReorderError(error instanceof Error ? error.message : String(error));
    }
  }
  // Taken out from its menu (issue #942): off its own page, if that's the one open, before it's read again.
  const navigate = useNavigate();
  async function removeItem(itemId: string) {
    const changed = await apiClient.removeSetlistItem(setId, itemId);
    setSet(changed);
    announceSetChanged(changed);
    if (pathname.endsWith(`/${itemId}`)) await navigate({ to: "/sets/$setlistId", params: { setlistId: setId } });
    await router.invalidate();
  }
  const menu = useSetItemMenu({ set, onReorder: (moved, ids) => void reorder(moved, ids), onRemove: removeItem, asks: true });
  const [failed, setFailed] = useState(false);
  // Changed on the set's page: shown as the API answered it, without fetching it again.
  useSetChanged(setId, setSet);
  // Fetched again when the set's page reloads its own (a song added, moved, removed…).
  const reloaded = useRouterState({ select: (s) => s.matches.find((match) => match.routeId.includes("$setlistId"))?.updatedAt });
  useEffect(() => {
    let cancelled = false;
    onlineOrKept(
      () => apiClient.getSetlist(setId),
      () => keptSetDetail(deviceStorage(), setId),
    )
      .then((detail) => {
        if (cancelled) return;
        setSet(detail);
        setFailed(!detail);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [setId, reloaded]);

  return (
    <>
      <div className="flex flex-col gap-2 border-b p-3">
        <PanelBack to={sets} onBack={onBack} kind={t("nav.kindSet")} />
        {set ? (
          <div className="flex items-start gap-1">
            <Link
              to="/sets/$setlistId"
              params={{ setlistId: set.id }}
              search={mode === "live" ? { overview: true } : {}}
              activeOptions={{ exact: true, includeSearch: false }}
              className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-1 py-0.5 hover:bg-sidebar-accent data-[status=active]:bg-sidebar-accent"
            >
              <span className="truncate text-base font-medium text-foreground" data-testid="sidebar-panel-title">{setlistTitle(set, t, i18n.language)}</span>
              <span className="truncate text-xs text-muted-foreground">{[setOwnerLabel(set, t), t("nav.itemCount", { count: set.items.length })].join(" · ")}</span>
            </Link>
            {/* What the songs show on their right (issue #199), on this device. */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button type="button" className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" aria-label={t("sets.showDetails")} title={t("sets.showDetails")} data-testid="sidebar-set-details" />
                }
              >
                <SlidersHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuLabel>{t("sets.showDetails")}</DropdownMenuLabel>
                {SET_LIST_DETAILS.map((detail) => (
                  <DropdownMenuItem key={detail} closeOnClick={false} onClick={() => toggleSetDetail(detail)} data-testid={`sidebar-set-detail-${detail}`} data-checked={details.includes(detail)}>
                    <Check className={cn(!details.includes(detail) && "invisible")} />
                    {t(`sets.listDetails.${detail}`)}
                  </DropdownMenuItem>
                ))}
                {/* A segue or transition: the next song under it on the same page (issue #214). */}
                <DropdownMenuSeparator />
                <DropdownMenuItem closeOnClick={false} onClick={() => setStackSegues(!stacked)} data-testid="sidebar-stack-segues" data-checked={stacked}>
                  <Check className={cn(!stacked && "invisible")} />
                  {t("sets.stackSegues")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>
      {/* Played marks cleared, for the next service or rehearsal (issue #199). */}
      {progress?.played.length ? (
        <div className="flex items-center justify-between border-b px-3 py-1.5 text-xs text-muted-foreground">
          <span>{t("sets.playedCount", { count: progress.played.filter((id) => set?.items.some((item) => item.id === id) ?? true).length })}</span>
          {playedShared ? null : (
            <button type="button" className="rounded-md px-1.5 py-0.5 hover:bg-sidebar-accent hover:text-foreground" onClick={() => clearSetProgress(setId)} data-testid="sidebar-reset-played">
              {t("sets.fromTheTop")}
            </button>
          )}
        </div>
      ) : null}
      {reorderError ? (
        <p className="border-b px-3 py-1.5 text-xs text-destructive" role="alert">
          {reorderError}
        </p>
      ) : null}
      {failed ? (
        <p className="p-3 text-sm text-muted-foreground">{t("nav.listUnavailable")}</p>
      ) : set ? (
        <RowMenu testId="set-item-menu" items={(id, at) => menu.items(id, at, operating ? { to: "/sets/$setlistId/operate", params: { setlistId: setId }, search: { item: id } } : undefined)}>
        <ReorderRows id="sidebar-set-songs" set={set} onReorder={(moved, ids) => void reorder(moved, ids)}>
          {(rows) => (
            <PanelList empty={t("sets.emptySet")}>
              {rows.map(({ row, index: place }) => row.kind === "segment" ? <SetSegmentEntry key={row.id} place={place} segment={row.segment} /> : (
                // Its place in the whole set, whatever its segment (issue #887).
                <SetSongEntry
                  key={row.id}
                  place={place}
                  set={set}
                  item={row.item}
                  index={set.items.indexOf(row.item)}
                  pathname={pathname}
                  played={!!progress?.played.includes(row.id)}
                  now={playing === row.id}
                  operating={operating ? { looked: looked ?? onScreens } : null}
                  details={details}
                  onTransition={(kind) => void changeTransition(row.id, kind)}
                />
              ))}
            </PanelList>
          )}
        </ReorderRows>
        </RowMenu>
      ) : null}
      {menu.dialogs}
    </>
  );
}

/** A segment's heading (issue #887): items are dropped around it; it's renamed and moved on the set's page. */
function SetSegmentEntry({ place, segment }: { place: number; segment: SetSegment }) {
  const { ref } = useReorderRow({ id: segment.id, index: place, movable: false });
  return (
    <li ref={ref} className="truncate px-3 pt-3 pb-1 text-xs font-semibold text-muted-foreground first:pt-1.5" data-testid="sidebar-set-segment">
      {segment.name}
    </li>
  );
}

/** The details' columns (issue #199): as wide as their longest value, so they line up. */
const DETAIL_WIDTHS: Record<Exclude<SetListDetailValue, "TRANSITION">, string> = { KEY: "w-7", TEMPO: "w-7", TIME_SIGNATURE: "w-7", LENGTH: "w-9" };

/** A song of the set in the sidebar, the same in every mode: moved by its handle, and what happens after it chosen, by who can change the set; in Live, the one playing marked. */
function SetSongEntry({
  place,
  set,
  item,
  index,
  pathname,
  played,
  now,
  operating,
  details,
  onTransition,
}: {
  /** Among the rows, segments counted. */
  place: number;
  set: SetlistDetail;
  item: SetlistDetail["items"][number];
  index: number;
  pathname: string;
  played: boolean;
  now: boolean;
  /** In the operator's view (issue #277): the song whose slides it shows. */
  operating: { looked: string | null } | null;
  details: SetListDetailValue[];
  onTransition: (kind: SetTransitionValue | null) => void;
}) {
  const { t } = useTranslation();
  const { mode } = useMode();
  const editable = canEditSetItem(set, item);
  const { ref, handle, dragging } = useReorderRow({ id: item.id, index: place, movable: editable });
  const song = item.song;
  const title = setItemTitle(item, t);
  const baseKey = song?.key && item.arrangement ? (transposeKey(song.key, item.arrangement.transposeSteps) ?? song.key) : (song?.key ?? null);
  const playedKey = baseKey ? (transposeKey(baseKey, item.transposeSteps) ?? baseKey) : null;
  // What they chose to see on the right (issue #199), in columns that line up down the list.
  const values = details.filter((detail): detail is Exclude<SetListDetailValue, "TRANSITION"> => detail !== "TRANSITION");
  const trailing =
    details.length > 0 ? (
      <>
        {values.map((detail) => (
          <span key={detail} className={cn("text-right text-xs text-muted-foreground tabular-nums", DETAIL_WIDTHS[detail])} data-testid={`set-detail-${detail}`}>
            {setDetailValue(detail, item, playedKey) ?? ""}
          </span>
        ))}
        {details.includes("TRANSITION") ? (
          editable ? (
            <TransitionPicker kind={item.transition} onChange={onTransition} className="size-6 rounded-md" />
          ) : (
            <span className="flex size-6 items-center justify-center text-muted-foreground">
              <TransitionSymbol kind={item.transition} />
            </span>
          )
        ) : null}
      </>
    ) : null;
  return (
    <PanelEntry
      menu={item.id}
      trailing={trailing}
      active={operating ? operating.looked === item.id : pathname === `/sets/${set.id}/songs/${item.id}` || pathname === `/sets/${set.id}/live/${item.id}`}
      title={`${index + 1}. ${title}`}
      played={played ? t("sets.played") : null}
      now={now ? t("sets.now") : null}
      detail={song ? [item.arrangement?.name, transposeLabel(baseKey, item.transposeSteps, t)].filter(Boolean).join(" · ") : null}
      sortable={
        editable
          ? {
              ref,
              dragging,
              handle: (
                <button
                  type="button"
                  {...handle}
                  className="flex w-7 shrink-0 cursor-grab touch-none items-center justify-center border-b text-muted-foreground hover:bg-sidebar-accent hover:text-foreground active:cursor-grabbing"
                  aria-label={t("sets.dragToReorder", { title })}
                  data-testid="sidebar-drag-handle"
                >
                  <GripVertical className="size-4" />
                </button>
              ),
            }
          : undefined
      }
    >
      {(className, content) =>
        operating ? (
          // In the operator's view, its slides (issue #277).
          <Link to="/sets/$setlistId/operate" params={{ setlistId: set.id }} search={{ item: item.id }} replace className={className} aria-current={now ? "step" : undefined} data-testid="sidebar-operate-item">
            {content}
          </Link>
        ) : (
          // In Live, its Live view (issue #153).
          <Link to={mode === "live" ? "/sets/$setlistId/live/$itemId" : "/sets/$setlistId/songs/$itemId"} params={{ setlistId: set.id, itemId: item.id }} className={className} aria-current={now ? "step" : undefined}>
            {content}
          </Link>
        )
      }
    </PanelEntry>
  );
}

function SongbooksPanel({ title, pathname, songbooks, fromSongbook, back }: { title: string; pathname: string; songbooks: SongbookSummary[]; fromSongbook?: string; back?: { to: string; onBack: () => void } }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState("");
  const menu = useSongbookMenu();
  // In a songbook (its page, or a song opened from it): the panel lists its songs; back to the songbooks from there.
  const openBook = /^\/songbooks\/(?!new$)([^/]+)/.exec(pathname)?.[1] ?? fromSongbook ?? null;
  const [listingBooks, setListingBooks] = useState(false);
  useEffect(() => setListingBooks(false), [pathname]);
  if (openBook && !listingBooks) return <SongbookSongsPanel songbookId={openBook} pathname={pathname} songbooks={title} onBack={() => setListingBooks(true)} />;
  const shown = songbooks.filter((book) => fold(`${book.name} ${book.abbreviation ?? ""}`).includes(fold(filter.trim())));
  return (
    <>
      <PanelHeader title={title} filter={filter} onFilter={setFilter} back={back} />
      <NewRow to="/songbooks/new" label={t("songbooks.createSongbook")} />
      <RowMenu
        testId="songbook-menu"
        items={(id) => {
          const book = shown.find((one) => one.id === id);
          return book ? menu.items(book) : null;
        }}
      >
      <PanelList empty={filter ? undefined : t("songbooks.noSongbooksYet")}>
        {shown.map((book) => (
          <PanelEntry
            key={book.id}
            menu={book.id}
            active={pathname === `/songbooks/${book.id}`}
            title={book.name}
            // Shared with you (issue #211), marked as such.
            detail={[book.abbreviation, book.publisher, book.ownerScope !== "GLOBAL" && (book.access === "view" || book.access === "edit") ? t("songbookSharing.sharedMark") : null].filter(Boolean).join(" · ")}
            leading={<EntityAvatar name={book.name} color={book.color} avatarUrl={book.avatarUrl} size={28} />}
          >
            {(className, content) => (
              <Link to="/songbooks/$songbookId" params={{ songbookId: book.id }} className={className}>
                {content}
              </Link>
            )}
          </PanelEntry>
        ))}
      </PanelList>
      </RowMenu>
      {menu.dialogs}
    </>
  );
}

/** One songbook's songs (issue #80), by number: filtered by number or title, the one you're on marked. */
function SongbookSongsPanel({ songbookId, pathname, songbooks, onBack }: { songbookId: string; pathname: string; songbooks: string; onBack: () => void }) {
  const { t } = useTranslation();
  const [book, setBook] = useState<SongbookDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("");
  const menu = useSongMenu();
  // Fetched again when the songbook's page reloads its own (an entry added or removed…).
  const reloaded = useRouterState({ select: (s) => s.matches.find((match) => match.routeId.includes("$songbookId"))?.updatedAt });
  useEffect(() => {
    let cancelled = false;
    onlineOrKept(
      () => apiClient.getSongbook(songbookId),
      () => keptSongbook(deviceStorage(), songbookId),
    )
      .then((detail) => {
        if (cancelled) return;
        setBook(detail ?? null);
        setFailed(!detail);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [songbookId, reloaded]);
  // "JEMK 167", "JEMK167" in JEM Kids: its number alone (issue #424), as the search box reads a reference.
  const reference = book ? songbookReferences(filter.trim()).find((one) => one.book && songbookMatches(book, one.book)) : undefined;
  const wanted = fold(reference?.code ?? filter.trim());
  // A number finds that entry (and those it starts); words, the titles.
  const byNumber = /^\d+$/.test(wanted);
  const shown = (book?.entries ?? []).filter((entry) =>
    byNumber ? (entry.entryCode ?? "").startsWith(wanted) : fold(`${entry.entryCode ?? ""} ${entry.songVersionTitle ?? ""}`).includes(wanted),
  );

  return (
    <>
      <div className="flex flex-col gap-2 border-b p-3">
        <PanelBack to={songbooks} onBack={onBack} kind={t("nav.kindSongbook")} />
        {book ? (
          <Link
            to="/songbooks/$songbookId"
            params={{ songbookId: book.id }}
            className="flex flex-col gap-0.5 rounded-md px-1 py-0.5 hover:bg-sidebar-accent data-[status=active]:bg-sidebar-accent"
          >
            <span className="truncate text-base font-medium text-foreground" data-testid="sidebar-panel-title">{book.name}</span>
            <span className="truncate text-xs text-muted-foreground">{[book.abbreviation, t("nav.songCount", { count: book.entries.length })].filter(Boolean).join(" · ")}</span>
          </Link>
        ) : null}
        <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("nav.filter")} aria-label={t("nav.filter")} className="h-8 bg-background" />
      </div>
      {failed ? (
        <p className="p-3 text-sm text-muted-foreground">{t("nav.listUnavailable")}</p>
      ) : book ? (
        <RowMenu
          testId="song-menu"
          items={(id, at) => {
            const entry = shown.find((one) => one.id === id);
            // One they can't see has no title, and nothing to do to it.
            if (!entry?.songVersionTitle) return null;
            return menu.items({ id: entry.songVersionId, title: entry.songVersionTitle }, { to: "/library/$songVersionId", params: { songVersionId: entry.songVersionId }, search: { songbook: book.id } }, at);
          }}
        >
        <PanelList empty={filter ? undefined : t("songbooks.noEntriesYet")}>
          {shown.map((entry) => (
            <PanelEntry
              key={entry.id}
              menu={entry.id}
              active={pathname === `/library/${entry.songVersionId}`}
              title={[entry.entryCode, entry.songVersionTitle ?? t("sets.hiddenSong")].filter(Boolean).join(". ")}
              detail={entry.sectionLabel}
            >
              {(className, content) => (
                <Link to="/library/$songVersionId" params={{ songVersionId: entry.songVersionId }} search={{ songbook: book.id }} className={className}>
                  {content}
                </Link>
              )}
            </PanelEntry>
          ))}
        </PanelList>
        </RowMenu>
      ) : null}
      {menu.dialogs}
    </>
  );
}

function TeamsPanel({ title, pathname, teams, back }: { title: string; pathname: string; teams: TeamSummary[]; back?: { to: string; onBack: () => void } }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState("");
  const shown = teams.filter((team) => fold(team.name).includes(fold(filter.trim())));
  return (
    <>
      <PanelHeader title={title} filter={filter} onFilter={setFilter} back={back} />
      <NewRow to="/teams/new" label={t("teams.newTeam")} />
      <PanelList empty={filter ? undefined : t("nav.noTeams")}>
        {shown.map((team) => (
          <PanelEntry key={team.id} active={pathname === `/teams/${team.id}`} title={team.name} detail={team.description} leading={<EntityAvatar name={team.name} color={team.color} avatarUrl={team.avatarUrl} size={28} />}>
            {(className, content) => (
              <Link to="/teams/$teamId" params={{ teamId: team.id }} className={className}>
                {content}
              </Link>
            )}
          </PanelEntry>
        ))}
      </PanelList>
    </>
  );
}

function PeoplePanel({ title, back }: { title: string; back?: { to: string; onBack: () => void } }) {
  const { t } = useTranslation();
  const [people, setPeople] = useState<PeopleOverview["people"] | null>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    apiClient
      .getPeople()
      .then((overview) => setPeople(overview.people))
      .catch(() => setPeople([]));
  }, []);
  const shown = (people ?? []).filter((person) => fold(person.displayName).includes(fold(filter.trim())));
  return (
    <>
      <PanelHeader title={title} filter={filter} onFilter={setFilter} back={back} />
      <PanelList empty={filter ? undefined : t("people.none")}>
        {shown.map((person) => (
          <PanelEntry key={person.id} active={false} title={person.displayName}>
            {(className, content) => (
              <Link to="/people" className={className}>
                {content}
              </Link>
            )}
          </PanelEntry>
        ))}
      </PanelList>
    </>
  );
}

function LinksPanel({ title, pathname, links }: { title: string; pathname: string; links: { to: LinkProps["to"] & string; label: string; icon: ReactNode }[] }) {
  return (
    <>
      <PanelHeader title={title} />
      <nav className="flex min-h-0 flex-col gap-1 overflow-y-auto p-2">
        {links.map((link) => {
          const active = pathname.startsWith(link.to);
          return (
            <Link
              key={link.to}
              to={link.to}
              data-active={active}
              aria-current={active ? "page" : undefined}
              className={cn("flex h-9 shrink-0 items-center gap-2 rounded-md px-2 text-sm hover:bg-sidebar-accent [&>svg]:size-4", active && "bg-sidebar-accent font-medium")}
            >
              {link.icon}
              {link.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
