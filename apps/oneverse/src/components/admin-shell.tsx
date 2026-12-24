import { Link, useNavigate, useRouterState, type LinkProps } from "@tanstack/react-router";
import { ArchiveRestore, AudioWaveform, BadgeCheck, Bell, BookMarked, Bot, Bug, Building2, Database, Disc3, ExternalLink, FileStack, FlaskConical, Guitar, Handshake, HelpCircle, Images, KeyRound, ClipboardCheck, Megaphone, Puzzle, Server, ShieldCheck, Users, UsersRound, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { docsPageUrl } from "@oneverse/app/docs";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import { AdminVersion } from "#/components/admin-version";
import { appAddresses } from "#/lib/apps";
import type { TextKey } from "@oneverse/ui/lib/texts";

type AdminPage = { to: LinkProps["to"] & string; label: TextKey; icon: LucideIcon };

/** Admin's pages (issue #850), by what they're about: who's here, the server for every app, then each app's own. */
const GROUPS: { id: "people" | "server" | "content" | "songverse" | "slides"; pages: AdminPage[] }[] = [
  {
    id: "people",
    pages: [
      { to: "/admin/users", label: "nav.adminUsers", icon: Users },
      { to: "/admin/teams", label: "nav.adminTeams", icon: UsersRound },
      { to: "/admin/organizations", label: "nav.adminOrganizations", icon: Building2 },
      { to: "/admin/roles", label: "nav.adminRoles", icon: BadgeCheck },
    ],
  },
  {
    id: "server",
    pages: [
      { to: "/admin/auth", label: "nav.adminAuth", icon: KeyRound },
      { to: "/admin/security", label: "nav.adminSecurity", icon: ShieldCheck },
      { to: "/admin/notifications", label: "nav.adminNotifications", icon: Bell },
      { to: "/admin/announcements", label: "nav.adminAnnouncements", icon: Megaphone },
      { to: "/admin/collaboration", label: "nav.adminCollaboration", icon: Handshake },
      { to: "/admin/features", label: "nav.adminFeatures", icon: FlaskConical },
      { to: "/admin/agents", label: "nav.adminAgents", icon: Bot },
      { to: "/admin/plugins", label: "nav.adminPlugins", icon: Puzzle },
      { to: "/admin/storage", label: "nav.adminStorage", icon: Database },
      { to: "/admin/backups", label: "nav.adminBackups", icon: ArchiveRestore },
      { to: "/admin/server", label: "nav.adminServer", icon: Server },
      { to: "/admin/error-reporting", label: "nav.adminErrorReporting", icon: Bug },
    ],
  },
  { id: "content", pages: [{ to: "/admin/bibles", label: "nav.adminBibles", icon: BookMarked }] },
  {
    id: "songverse",
    pages: [
      { to: "/admin/instruments", label: "nav.adminInstruments", icon: Guitar },
      { to: "/admin/stem-separation", label: "nav.adminStemSeparation", icon: AudioWaveform },
      { to: "/admin/catalogs", label: "nav.adminCatalogs", icon: FileStack },
      { to: "/admin/metadata", label: "nav.adminMetadata", icon: Disc3 },
    ],
  },
  { id: "slides", pages: [{ to: "/admin/free-pictures", label: "nav.adminFreePictures", icon: Images }] },
];

/**
 * Admin's frame (issue #850), as Settings has one: its pages down the side
 * on a wide screen, a Select at the top on a phone, the open page beside
 * them. Songs waiting for review are read in Songverse, so Review opens there.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const current = GROUPS.flatMap((group) => group.pages).find((page) => pathname.startsWith(page.to))?.to ?? "/admin/users";
  const row = "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-foreground/80 hover:bg-accent hover:text-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0";
  const review = `${appAddresses().songverse}/review`;
  // The Song provider plugin has a page of its own in the docs.
  // `view` opens the parts of the docs for admins (apps/docs/README.md).
  const help = `${docsPageUrl(current === "/admin/plugins" ? "song-providers" : "admin", i18n.language)}?view=admin,reviewer,stems`;

  return (
    <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-8" data-testid="admin">
      <div className="flex flex-col gap-3 md:w-56 md:shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xl font-semibold">{t("nav.admin")}</span>
          <a href={help} target="_blank" rel="noopener" className={cn(row, "md:hidden")}>
            <HelpCircle />
            {t("nav.help")}
          </a>
        </div>
        <NativeSelect className="w-full md:hidden" aria-label={t("admin.page")} value={current} onChange={(event) => void navigate({ to: event.target.value })} data-testid="admin-picker">
          {GROUPS.map((group) => (
            <optgroup key={group.id} label={t(`admin.groups.${group.id}`)}>
              {group.pages.map((page) => (
                <option key={page.to} value={page.to}>
                  {t(page.label)}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
        <nav aria-label={t("nav.admin")} className="hidden flex-col gap-0.5 md:flex" data-testid="admin-nav">
          {GROUPS.map((group) => (
            <div key={group.id} className="flex flex-col gap-0.5">
              <span className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t(`admin.groups.${group.id}`)}</span>
              {group.pages.map(({ to, label, icon: Icon }) => (
                <Link key={to} to={to} className={cn(row, to === current && "bg-primary font-medium text-primary-foreground hover:bg-primary hover:text-primary-foreground")} aria-current={to === current ? "page" : undefined}>
                  <Icon />
                  {t(label)}
                </Link>
              ))}
              {group.id === "songverse" ? (
                <a href={review} className={row} title={t("settings.opensIn", { app: "Songverse" })} data-testid="admin-review">
                  <ClipboardCheck />
                  <span className="flex-1">{t("nav.review")}</span>
                  <ExternalLink className="opacity-60" aria-hidden />
                </a>
              ) : null}
            </div>
          ))}
        </nav>
        <div className="hidden flex-col border-t pt-2 md:flex">
          <a href={help} target="_blank" rel="noopener" className={row} data-testid="admin-help">
            <HelpCircle />
            {t("nav.help")}
          </a>
          <AdminVersion className="px-3 py-1.5" />
        </div>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
