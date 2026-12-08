import { AppSwitcher } from "@oneverse/app/components/app-switcher";
import { apiClient } from "#/lib/api-client";
import type { SetlistSummary, SongbookSummary, TeamSummary } from "@oneverse/core";
import { Link, useRouterState, type LinkProps } from "@tanstack/react-router";
import {
  ArrowLeft,
  AudioWaveform,
  BadgeCheck,
  Bell,
  Megaphone,
  Guitar,
  Bug,
  FlaskConical,
  Handshake,
  BookMarked,
  Puzzle,
  BookOpen,
  ChevronRight,
  ChevronsUpDown,
  ClipboardCheck,
  ArchiveRestore,
  Database,
  FileStack,
  Code,
  HelpCircle,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  ListFilter,
  ListMusic,
  LogOut,
  Moon,
  Music2,
  ShieldCheck,
  Sun,
  Users,
  UsersRound,
  ChevronLeft,
  Contact,
  Metronome,
  Star,
  CalendarDays,
  ClipboardList,
  Gauge,
  MicVocal,
  Waypoints,
  Music,
  Building2,
  Monitor,
  MonitorPlay,
  BookText,
  Check,
  ListChecks,
  Trash2,
  Server,
  Disc3,
  ChevronDown,
  HandHelping,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AdminVersion } from "#/components/admin-version";
import { useTranslation } from "react-i18next";
import type { AppSession } from "@oneverse/app/server-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { docsUrl, docsView } from "#/lib/docs";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { SOURCE_CODE_URL, setListing } from "@oneverse/core";
import { bibleTurnedOn } from "#/lib/bible";
import { forgetOffline } from "#/lib/offline-db";
import { setTheme, useMode } from "#/lib/mode";
import { forgetSmartLists, smartListSearch, useSmartLists } from "#/lib/smart-lists";
import { setlistTitle } from "#/lib/setlists";
import { useSetDrop, type SetDropTarget } from "#/components/set-drop";
import { forgetQuickSelection, useQuickSelection } from "#/lib/quick-selection";
import { appDataVersion } from "#/lib/app-data-version";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@oneverse/ui/components/collapsible";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@oneverse/ui/components/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@oneverse/ui/components/sidebar";
import { initials } from "@oneverse/ui/lib/initials";
import { useMyOrganizations } from "@oneverse/planning/organizations";
import { cn } from "@oneverse/ui/lib/utils";

export function AppSidebar({
  session,
  teams,
  songbooks,
  setlists,
  itemPanel,
}: {
  session: AppSession;
  teams: TeamSummary[];
  songbooks: SongbookSummary[];
  setlists: SetlistSummary[];
  /** On a phone, on one item: the list it was opened from, shown in place of the full sidebar until "Menu" (issue #80). */
  itemPanel?: ReactNode;
}) {
  const { t } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const inAdmin = pathname.startsWith("/admin");
  const { openMobile } = useSidebar();
  // Each time the sheet opens (or the page changes), it opens on the item's list.
  const [showMenu, setShowMenu] = useState(false);
  useEffect(() => setShowMenu(false), [openMobile, pathname]);

  if (itemPanel && !showMenu) {
    return (
      <Sidebar>
        <div className="flex h-full min-h-0 flex-col" data-testid="sidebar-item-sheet">
          <div className="flex items-center border-b pr-2">
            <button
              type="button"
              onClick={() => setShowMenu(true)}
              className="flex flex-1 items-center gap-1 px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground"
              data-testid="sidebar-menu"
            >
              <ChevronLeft className="size-4" />
              <Music2 className="size-4" />
              {t("nav.menu")}
            </button>
            {/* The other apps beside Songverse's mark, as in every app (issue #552). */}
            <AppSwitcher current="songverse" api={apiClient} className="size-8" />
          </div>
          {itemPanel}
        </div>
      </Sidebar>
    );
  }

  return (
    <Sidebar>
      {/* The other apps beside Songverse's name, as in every app (issue #552); under it when the sidebar is icons only. */}
      <SidebarHeader className="flex-row items-center group-data-[state=collapsed]/sidebar:flex-col">
        <Link to="/library" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 font-semibold">
          <Music2 className="size-5 shrink-0" />
          <SidebarLabel>Songverse</SidebarLabel>
        </Link>
        <AppSwitcher current="songverse" api={apiClient} className="size-8 shrink-0" />
      </SidebarHeader>
      {inAdmin ? (
        <AdminNav pathname={pathname} />
      ) : (
        <MainNav
          pathname={pathname}
          teams={teams}
          songbooks={songbooks}
          setlists={setlists}
          isGlobalAdmin={session.isGlobalAdmin}
          canReview={session.isGlobalAdmin || session.isReviewer}
          docsView={docsView(session)}
        />
      )}
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton className="h-12" data-testid="account-menu" />}>
                  <Avatar className="size-8 shrink-0">
                    {session.avatarUrl ? <AvatarImage src={sizedAvatarUrl(session.avatarUrl, 32)} alt="" /> : null}
                    <AvatarFallback className="text-xs">{initials(session.displayName)}</AvatarFallback>
                  </Avatar>
                  <SidebarLabel className="grid min-w-0 flex-1 text-left leading-tight">
                    <span className="truncate font-semibold">{session.displayName}</span>
                    <span className="truncate text-xs text-muted-foreground">{session.email}</span>
                  </SidebarLabel>
                  <SidebarLabel>
                    <ChevronsUpDown className="size-4 text-muted-foreground" />
                  </SidebarLabel>
                </DropdownMenuTrigger>
              <AccountMenuContent session={session} side="top" align="end" />
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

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
        <DropdownMenuLinkItem render={<a href={docsUrl(pathname, i18n.language, docsView(session))} target="_blank" rel="noopener" />}>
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

// The sidebar's coming sets (issue #642): this many, and as many more each Show more.
const SIDEBAR_SET_STEP = 5;

// Which of the sidebar's sections someone opened or closed, on this device (issue #642). A section
// they never touched is closed, unless it's Sets or the page is in it.
const sidebarSections = createDeviceStore<Record<string, boolean>>("songverse.sidebarSections", {
  fallback: {},
  parse: (raw) => {
    try {
      const value: unknown = raw ? JSON.parse(raw) : {};
      return value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([, open]) => typeof open === "boolean")) as Record<string, boolean> : {};
    } catch {
      return {};
    }
  },
  format: (value) => (Object.keys(value).length > 0 ? JSON.stringify(value) : null),
});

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

/** Hides its children in icon-rail (collapsed, non-mobile) mode - same rule SidebarGroupLabel follows. */
function SidebarLabel({ children, className }: { children: ReactNode; className?: string }) {
  const { state, isMobile } = useSidebar();
  if (state === "collapsed" && !isMobile) return null;
  return <span className={className}>{children}</span>;
}

interface NavItem {
  key: string;
  label: string;
  isActive: boolean;
  icon?: ReactNode;
  muted?: boolean;
  /** How many songs it holds, at the row's right (Songs, a songbook, a set). */
  count?: number;
  link: { to: NonNullable<LinkProps["to"]>; params?: Record<string, string>; search?: object };
  /** A set, while a song is dragged from the library (issue #330). */
  drop?: SetDropTarget;
}

/**
 * A sidebar entry with its own list under it (Library, Sets, Songbooks,
 * Teams), as a collapsible list: the full sidebar, on a phone and on a
 * section's own page; inside a section, the nested sidebar's panel lists
 * them instead (#80).
 */
function NavGroup({
  icon,
  label,
  to,
  isActive,
  items,
  empty,
  testId,
  section,
  openByDefault = false,
  more,
}: {
  icon: ReactNode;
  label: string;
  to: NavItem["link"]["to"];
  isActive: boolean;
  items: NavItem[];
  empty?: string;
  testId?: string;
  /** Its key in the device's open sections. */
  section: string;
  /** Open until they close it (Sets); the others are closed until opened, or while the page is in them. */
  openByDefault?: boolean;
  /** A last line that shows more of its items, in place. */
  more?: { label: string; onClick: () => void };
}) {
  const { t, i18n } = useTranslation();
  const chosen = sidebarSections.use()[section];
  // The page is in it: its own page, or one under it (a song under Library).
  const within = useRouterState({ select: (state) => state.location.pathname === to || state.location.pathname.startsWith(`${to}/`) });
  const open = chosen ?? (openByDefault || isActive || within);
  return (
    <Collapsible open={open} onOpenChange={(next) => sidebarSections.set({ ...sidebarSections.get(), [section]: next })} className="group/collapsible" data-section={section} data-open={open ? "" : undefined}>
      <SidebarMenuItem>
        <SidebarMenuButton isActive={isActive} tooltip={label} render={<Link to={to} />}>
            {icon}
            <span>{label}</span>
          </SidebarMenuButton>
        <CollapsibleTrigger render={<SidebarMenuAction />}>
            <ChevronRight className="transition-transform group-data-open/collapsible:rotate-90" />
            <span className="sr-only">{t("nav.toggle")}</span>
          </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub data-testid={testId}>
            {items.length === 0 && empty ? <p className="px-2 py-1 text-xs text-muted-foreground">{empty}</p> : null}
            {/* Show more comes before View all, the list's last line. */}
            {[...items.filter((item) => item.key !== "all"), ...(more ? [null] : []), ...items.filter((item) => item.key === "all")].map((item) => item === null ? (
              <SidebarMenuSubItem key="more">
                <SidebarMenuSubButton render={<button type="button" onClick={more!.onClick} className="w-full text-muted-foreground" data-testid={`${section}-more`} />}>
                  <ChevronDown />
                  <span className="truncate">{more!.label}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ) : (
              <SidebarMenuSubItem
                key={item.key}
                {...item.drop?.props}
                data-drop-state={item.drop?.state}
                className={cn(
                  item.drop && "rounded-md border border-dashed border-transparent [&_*]:pointer-events-none",
                  item.drop?.state === "addable" && "border-sidebar-border",
                  item.drop?.over && "border-primary bg-sidebar-accent",
                  (item.drop?.state === "refused" || item.drop?.state === "loading") && "opacity-50",
                )}
              >
                <SidebarMenuSubButton isActive={item.isActive} render={<Link {...(item.link as LinkProps)} className={cn(item.muted && "text-muted-foreground")} />}>
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                    {item.drop?.state === "in" ? (
                      <Check className="ml-auto text-primary" aria-label={t("sets.addToSet.inIt")} />
                    ) : item.count !== undefined ? (
                      <span className="ml-auto shrink-0 pl-1 text-xs text-muted-foreground tabular-nums" data-testid="sidebar-count">
                        {item.count.toLocaleString(i18n.language)}
                      </span>
                    ) : null}
                  </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

function MainNav({
  pathname,
  teams,
  songbooks,
  setlists,
  isGlobalAdmin,
  canReview,
  docsView,
}: {
  pathname: string;
  teams: TeamSummary[];
  songbooks: SongbookSummary[];
  setlists: SetlistSummary[];
  isGlobalAdmin: boolean;
  canReview: boolean;
  /** What the docs show them (issue #160). */
  docsView: string;
}) {
  const { t, i18n } = useTranslation();
  const organizations = useMyOrganizations();
  // Upcoming and undated sets come first (the API's order); past ones are
  // on the Sets page. A team's event sets only for dates you signed up for (issue #235).
  const sidebarSets = setlists.filter((set) => setListing(set) === "sidebar");
  const [setsShown, setSetsShown] = useState(SIDEBAR_SET_STEP);
  const shownSetlists = sidebarSets.slice(0, setsShown);
  // A song dragged from the library goes in the set it's dropped on (issue #330).
  const setDrop = useSetDrop();
  const quick = useQuickSelection();
  const smartLists = useSmartLists();
  const requestCount = useSongRequestCount(pathname);
  const libraryCounts = useLibraryCounts(pathname);
  const listId = useRouterState({ select: (s) => (s.location.search as { list?: string }).list });
  const favorites = useRouterState({ select: (s) => !!(s.location.search as { favorites?: boolean }).favorites });

  return (
    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu>
          <NavGroup
            icon={<Music2 />}
            label={t("nav.library")}
            to="/library"
            // Library is its home (and a song); Songs, Favorites, a smart list and Artists are marked on their own.
            isActive={pathname === "/library" || (/^\/library\/[^/]+/.test(pathname) && !/^\/library\/(songs|artists|new|requests)\/?$/.test(pathname))}
            testId="library-sections"
            section="library"
            items={[
              // Songs (the whole list), favorites, artists, and the user's smart lists (issues #58, #81).
              { key: "songs", label: t("nav.songs"), icon: <Music />, count: libraryCounts?.songs, isActive: pathname === "/library/songs" && !listId && !favorites, link: { to: "/library/songs" as const } },
              {
                key: "favorites",
                label: t("library.home.favorites"),
                icon: <Star />,
                count: libraryCounts?.favorites,
                isActive: pathname === "/library/songs" && favorites,
                link: { to: "/library/songs" as const, search: { favorites: true } },
              },
              { key: "artists", label: t("nav.artists"), icon: <MicVocal />, count: libraryCounts?.artists, isActive: pathname === "/library/artists" || pathname.startsWith("/library/artists/"), link: { to: "/library/artists" as const } },
              // Songs by chord progression (issue #204).
              { key: "progressions", label: t("nav.progressions"), icon: <Waypoints />, isActive: pathname === "/library/progressions", link: { to: "/library/progressions" as const } },
              ...smartLists.map((list) => ({
                key: list.id,
                label: list.name,
                icon: <ListFilter />,
                isActive: pathname === "/library/songs" && listId === list.id,
                link: { to: "/library/songs" as const, search: smartListSearch(list) },
              })),
              // Songs asked for one's teams and organisations (issue #644), with how many wait for one.
              {
                key: "requests",
                label: t("requests.nav"),
                count: requestCount,
                icon: <HandHelping />,
                isActive: pathname === "/library/requests",
                link: { to: "/library/requests" as const },
              },
              // Deleted songs, for 30 days (issue #340).
              { key: "bin", label: t("bin.open"), icon: <Trash2 />, count: libraryCounts?.bin, isActive: pathname === "/library/bin", link: { to: "/library/bin" as const } },
            ]}
          />
          <NavGroup
            icon={<ListMusic />}
            label={t("nav.sets")}
            to="/sets"
            isActive={pathname.startsWith("/sets")}
            empty={t("sets.noSetsYet")}
            items={[
              // The Quick selection (issue #334), once it holds songs - or to drop one on.
              ...(quick?.songs.length || setDrop.dragging || pathname === "/quick-selection"
                ? [
                    {
                      key: "quick-selection",
                      label: t("quickSelection.title"),
                      count: quick?.songs.length ?? 0,
                      icon: <ListChecks />,
                      isActive: pathname === "/quick-selection",
                      link: { to: "/quick-selection" as const },
                      drop: setDrop.quickTarget(),
                    },
                  ]
                : []),
              ...shownSetlists.map((set) => ({
                key: set.id,
                label: setlistTitle(set, t, i18n.language),
                // A set with a date, a calendar; one without, a list (issue #151).
                icon: set.eventDate ? <CalendarDays /> : <ClipboardList />,
                isActive: pathname === `/sets/${set.id}`,
                link: { to: "/sets/$setlistId" as const, params: { setlistId: set.id } },
                // Its songs alone (not texts, passages or decks); a copy kept offline before had none.
                count: set.songCount,
                drop: setDrop.target(set.id),
              })),
              // Every set, past ones too, on the Sets page.
              ...(sidebarSets.length > shownSetlists.length && !setDrop.dragging
                ? [{ key: "all", label: t("sets.viewAll", { count: sidebarSets.length }), muted: true, isActive: false, link: { to: "/sets" as const } }]
                : []),
            ]}
            section="sets"
            openByDefault
            more={sidebarSets.length > shownSetlists.length && !setDrop.dragging ? { label: t("sets.showMore", { count: Math.min(SIDEBAR_SET_STEP, sidebarSets.length - shownSetlists.length) }), onClick: () => setSetsShown(setsShown + SIDEBAR_SET_STEP) } : undefined}
          />
          {setDrop.dragging ? (
            <li className="px-4 py-1 text-xs text-muted-foreground" data-testid="set-drop-hint">
              {t("sets.dropOnSet.title")}
            </li>
          ) : null}
          {setDrop.dialog}
          <NavGroup
            icon={<BookOpen />}
            label={t("nav.songbooks")}
            section="songbooks"
            to="/songbooks"
            isActive={pathname.startsWith("/songbooks")}
            empty={t("songbooks.noSongbooksYet")}
            items={songbooks.map((songbook) => ({
              key: songbook.id,
              label: songbook.name,
              icon: <EntityAvatar name={songbook.name} color={songbook.color} avatarUrl={songbook.avatarUrl} size={16} />,
              isActive: pathname === `/songbooks/${songbook.id}`,
              link: { to: "/songbooks/$songbookId" as const, params: { songbookId: songbook.id } },
              count: songbook.songCount,
            }))}
          />
          <NavGroup
            icon={<UsersRound />}
            label={t("nav.teams")}
            section="teams"
            to="/teams"
            isActive={pathname.startsWith("/teams")}
            empty={t("nav.noTeams")}
            items={teams.map((team) => ({
              key: team.id,
              label: team.name,
              icon: <EntityAvatar name={team.name} color={team.color} avatarUrl={team.avatarUrl} size={16} />,
              // Its songs.
              count: team.songCount,
              isActive: pathname === `/teams/${team.id}`,
              link: { to: "/teams/$teamId" as const, params: { teamId: team.id } },
            }))}
          />

          {/* The organisations one's in (issue #241), when the server has them. */}
          {organizations && organizations.mode !== "NONE" && (organizations.organizations.length > 0 || organizations.canCreate) ? (
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname.startsWith("/organizations")} tooltip={t("nav.organizations")} render={<Link to="/organizations" data-testid="sidebar-organizations" />}>
                <Building2 />
                <span>{t("nav.organizations")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ) : null}

          {/* The people you share songs with (issue #77). */}
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname.startsWith("/people")} tooltip={t("nav.people")} render={<Link to="/people" />}>
                <Contact />
                <span>{t("nav.people")}</span>
              </SidebarMenuButton>
          </SidebarMenuItem>

          {/* My calendar (issue #235). */}
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname === "/calendar"} tooltip={t("nav.calendar")} render={<Link to="/calendar" />}>
              <CalendarDays />
              <span>{t("nav.calendar")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>

      {/* Tools (issue #147): the metronome (issue #2), and a tuner to come. */}
      <SidebarGroup>
        <SidebarGroupLabel>{t("nav.tools")}</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname === "/metronome"} tooltip={t("nav.metronome")} render={<Link to="/metronome" />}>
              <Metronome />
              <span>{t("nav.metronome")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname === "/tuner"} tooltip={t("nav.tuner")} render={<Link to="/tuner" />}>
              <Gauge />
              <span>{t("nav.tuner")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {/* The Bible (issue #310), when one of one's teams or organisations turned it on. */}
          {bibleTurnedOn(teams, organizations) ? (
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname === "/bible"} tooltip={t("nav.bible")} render={<Link to="/bible" />} data-testid="nav-bible">
                <BookText />
                <span>{t("nav.bible")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ) : null}
          {/* Screens (issue #222): one's own, one's teams' and organisations'. */}
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname === "/screens"} tooltip={t("nav.screens")} render={<Link to="/screens" />} data-testid="nav-screens">
              <Monitor />
              <span>{t("nav.screens")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {/* The operator's view (issue #358) of today's set, or the next one. */}
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname.endsWith("/operate")} tooltip={t("nav.operator")} render={<Link to="/sets/current" search={{ to: "operate" }} data-testid="nav-operator" />}>
              <MonitorPlay />
              <span>{t("nav.operator")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>

      {/* The documentation, docked at the bottom for everyone (issue #147). */}
      <SidebarGroup className="mt-auto">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={t("nav.documentation")} render={<a href={docsUrl(pathname, i18n.language, docsView)} target="_blank" rel="noopener" data-testid="sidebar-docs" />}>
              <HelpCircle />
              <span>{t("nav.documentation")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>

      {canReview || isGlobalAdmin ? (
        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.admin")}</SidebarGroupLabel>
          <SidebarMenu>
            {canReview ? (
              <SidebarMenuItem>
                <SidebarMenuButton isActive={pathname.startsWith("/review")} tooltip={t("nav.review")} render={<Link to="/review" />}>
                    <ClipboardCheck />
                    <span>{t("nav.review")}</span>
                  </SidebarMenuButton>
              </SidebarMenuItem>
            ) : null}
            {isGlobalAdmin ? (
              <SidebarMenuItem>
                <SidebarMenuButton isActive={pathname.startsWith("/admin")} tooltip={t("nav.adminDashboard")} render={<Link to="/admin" />}>
                    <ShieldCheck />
                    <span>{t("nav.adminDashboard")}</span>
                  </SidebarMenuButton>
              </SidebarMenuItem>
            ) : null}
          </SidebarMenu>
        </SidebarGroup>
      ) : null}
    </SidebarContent>
  );
}

function AdminNav({ pathname }: { pathname: string }) {
  const { t } = useTranslation();
  const sections = [
    { to: "/admin/users" as const, label: t("nav.adminUsers"), icon: Users },
    { to: "/admin/teams" as const, label: t("nav.adminTeams"), icon: UsersRound },
    { to: "/admin/organizations" as const, label: t("nav.adminOrganizations"), icon: Building2 },
    { to: "/admin/roles" as const, label: t("nav.adminRoles"), icon: BadgeCheck },
    { to: "/admin/instruments" as const, label: t("nav.adminInstruments"), icon: Guitar },
    { to: "/admin/auth" as const, label: t("nav.adminAuth"), icon: KeyRound },
    { to: "/admin/security" as const, label: t("nav.adminSecurity"), icon: ShieldCheck },
    { to: "/admin/notifications" as const, label: t("nav.adminNotifications"), icon: Bell },
    { to: "/admin/announcements" as const, label: t("nav.adminAnnouncements"), icon: Megaphone },
    { to: "/admin/collaboration" as const, label: t("nav.adminCollaboration"), icon: Handshake },
    { to: "/admin/features" as const, label: t("nav.adminFeatures"), icon: FlaskConical },
    { to: "/admin/error-reporting" as const, label: t("nav.adminErrorReporting"), icon: Bug },
    { to: "/admin/storage" as const, label: t("nav.adminStorage"), icon: Database },
    { to: "/admin/server" as const, label: t("nav.adminServer"), icon: Server },
    { to: "/admin/backups" as const, label: t("nav.adminBackups"), icon: ArchiveRestore },
    { to: "/admin/stem-separation" as const, label: t("nav.adminStemSeparation"), icon: AudioWaveform },
    { to: "/admin/catalogs" as const, label: t("nav.adminCatalogs"), icon: FileStack },
    { to: "/admin/metadata" as const, label: t("nav.adminMetadata"), icon: Disc3 },
    { to: "/admin/bibles" as const, label: t("nav.adminBibles"), icon: BookMarked },
    { to: "/admin/plugins" as const, label: t("nav.adminPlugins"), icon: Puzzle },
  ];

  return (
    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={t("nav.backToApp")} render={<Link to="/library" />}>
                <ArrowLeft />
                <span>{t("nav.backToApp")}</span>
              </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <SidebarGroup>
        <SidebarGroupLabel>{t("nav.admin")}</SidebarGroupLabel>
        <SidebarMenu>
          {sections.map((item) => (
            <SidebarMenuItem key={item.to}>
              <SidebarMenuButton isActive={pathname.startsWith(item.to)} tooltip={item.label} render={<Link to={item.to} />}>
                  <item.icon />
                  <span>{item.label}</span>
                </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroup>
      <AdminVersion className="mt-auto group-data-[collapsible=icon]:hidden" />
    </SidebarContent>
  );
}

/** How many requests wait for the user (issue #644): open ones to find, found ones to review; read again on each page. */
function useSongRequestCount(pathname: string): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    apiClient.countSongRequests().then(
      (answer) => !cancelled && setCount(answer.open),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return count;
}

interface LibraryCounts {
  songs: number;
  artists: number;
  favorites?: number;
  bin?: number;
}

let countsCache: { counts: LibraryCounts; version: number; at: number } | null = null;

/**
 * How many songs the Songs page lists, artists the Artists page and songs
 * the bin, for their rows: read again on a page change once the app has
 * changed something through the API, or after a minute (as the sidebar's
 * lists, lib/app-data.ts). Kept when offline.
 */
function useLibraryCounts(pathname: string): LibraryCounts | undefined {
  const [counts, setCounts] = useState(countsCache?.counts);
  useEffect(() => {
    if (countsCache && countsCache.version === appDataVersion && Date.now() - countsCache.at < 60_000) {
      setCounts(countsCache.counts);
      return;
    }
    let cancelled = false;
    const version = appDataVersion;
    apiClient.getSongStats().then(
      (stats) => {
        const next = { songs: stats.songCount, artists: stats.artistCount, favorites: stats.favoriteCount, bin: stats.binCount };
        countsCache = { counts: next, version, at: Date.now() };
        if (!cancelled) setCounts(next);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return counts;
}
