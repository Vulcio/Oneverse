import { useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronDown, Headphones, Mic, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { setMode, useMode, type AppMode } from "#/lib/mode";
import { cn } from "@oneverse/ui/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";

const SET_SONG = /^\/sets\/([^/]+)\/(songs|live)\/([^/]+)\/?$/;
const SET_PAGE = /^\/sets\/([^/]+)\/?$/;
const LIBRARY_LIVE = /^\/library\/([^/]+)\/live\/?$/;

/**
 * Edit / Practice / Live, at the top right of every page (the light or
 * dark theme is in the account menu, at the bottom of the sidebar). On a
 * song of a set, switching to or from Live also moves between
 * its page and its full-screen Live view.
 */
/**
 * `picker`: one button showing the mode, the others in its menu - Live's
 * header (#359), where switching is rare and room is short; `named` puts
 * the mode's name on that button.
 */
export function ModeSwitch({ className, picker = false, named = false }: { className?: string; picker?: boolean; named?: boolean }) {
  const { t } = useTranslation();
  const { mode } = useMode();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const overview = useRouterState({ select: (s) => !!(s.location.search as { overview?: true }).overview });
  const navigate = useNavigate();

  function choose(next: AppMode) {
    // The set's page, opened by its name in Live (?overview, issue #939): Live, chosen already or not, goes to the song from it.
    const setPage = SET_PAGE.exec(pathname);
    const toSong = setPage && next === "live" && overview;
    if (next === mode && !toSong) return;
    setMode(next);
    if (toSong) void navigate({ to: "/sets/$setlistId", params: { setlistId: setPage[1]! }, replace: true });
    const setSong = SET_SONG.exec(pathname);
    if (setSong && (next === "live" || mode === "live")) {
      const params = { setlistId: setSong[1]!, itemId: setSong[3]! };
      void navigate(next === "live" ? { to: "/sets/$setlistId/live/$itemId", params } : { to: "/sets/$setlistId/songs/$itemId", params });
    }
    // A library song full screen, leaving Live: back to its page (which opens Live by itself).
    const librarySong = LIBRARY_LIVE.exec(pathname);
    if (librarySong && mode === "live") void navigate({ to: "/library/$songVersionId", params: { songVersionId: librarySong[1]! } });
  }

  if (picker) {
    const modes = [
      { value: "edit" as const, label: t("mode.edit"), icon: Pencil },
      { value: "practice" as const, label: t("mode.practice"), icon: Headphones },
      { value: "live" as const, label: t("mode.live"), icon: Mic },
    ];
    const current = modes.find((one) => one.value === mode) ?? modes[2]!;
    const Icon = current.icon;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={t("mode.picker", { mode: current.label })}
              className={cn("flex h-10 shrink-0 items-center gap-1 rounded-lg bg-primary px-2 text-sm font-medium text-primary-foreground shadow-xs [&_svg]:size-4", className)}
              data-testid="mode-picker"
            />
          }
        >
          <Icon className="size-5!" />
          {named ? <span>{current.label}</span> : null}
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuRadioGroup value={mode} aria-label={t("mode.label")}>
            {modes.map(({ value, label, icon: ModeIcon }) => (
              <DropdownMenuRadioItem key={value} value={value} onClick={() => choose(value)} className="py-2.5 text-base [&_svg]:size-4.5">
                <ModeIcon />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div className={cn("flex shrink-0 items-center gap-1", className)}>
      <div role="radiogroup" aria-label={t("mode.label")} className="flex rounded-lg border bg-muted p-0.5" data-testid="mode-switch">
        <ModeButton active={mode === "edit"} label={t("mode.edit")} onClick={() => choose("edit")}>
          <Pencil />
        </ModeButton>
        <ModeButton active={mode === "practice"} label={t("mode.practice")} onClick={() => choose("practice")}>
          <Headphones />
        </ModeButton>
        <ModeButton active={mode === "live"} label={t("mode.live")} onClick={() => choose("live")}>
          <Mic />
        </ModeButton>
      </div>
    </div>
  );
}

function ModeButton({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors [&_svg]:size-3.5",
        active ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
      {/* Icons only where the header is narrow: a phone, an upright iPad with the sidebar open. */}
      <span className="sr-only @xl:not-sr-only">{label}</span>
    </button>
  );
}
