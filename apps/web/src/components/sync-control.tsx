import { presenterChoices, syncStanding, syncStatus, type SyncSession, type SyncStanding, type SyncStatus } from "@oneverse/core";
import { useNavigate } from "@tanstack/react-router";
import { Check, MonitorUp, Presentation, RadioTower, Timer, Volume2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@oneverse/ui/components/dropdown-menu";
import { useMetronome } from "#/lib/metronome-engine";
import { useStems } from "#/lib/stem-engine";
import { allowPresenter, cueScreens, endSync, leadSync, publishPresenting, setSyncLevel, unlockSyncAudio, useSync, useSyncLevel } from "#/lib/sync-client";
import { cn } from "@oneverse/ui/lib/utils";

/** The cues a singer has (issue #322), in the order they're read. */
const CUES = [
  ["previous", "item", "screens.cuePreviousItem"],
  ["previous", "section", "screens.cuePreviousSection"],
  ["next", "section", "screens.cueNextSection"],
  ["next", "item", "screens.cueNextItem"],
] as const;

/** The levels a device follows the live session to (issue #561), closest first. */
const LEVELS = ["line", "section", "song"] as const;

/** What the menu's top line says of the session (see syncStatus), with the leader's name where it has one. */
const STATUS_KEYS: Record<SyncStatus, string> = {
  off: "sync.description",
  connecting: "sync.connecting",
  leading: "sync.leading",
  leaderOnline: "sync.leaderIs",
  leaderOffline: "sync.leaderOffline",
  noLeader: "sync.noLeader",
  waitingForLeader: "sync.waitingForLeader",
};

/** The button's word for where this device stands. */
const STANDING_KEYS: Record<SyncStanding, string> = { off: "sync.button", leading: "sync.leading", following: "sync.followingShort", on: "sync.button" };

/**
 * The live session (issues #13, #561) for a set: joined or left, how closely
 * this device follows it, who leads, and Lead or End for those who can edit
 * the set. On a set's page, its songs and Live (which joins it by itself).
 */
export function SyncControl({ setId, itemId, compact = false, className }: { setId: string; itemId?: string; compact?: boolean; className?: string }) {
  const { t } = useTranslation();
  const sync = useSync();
  const metronome = useMetronome();
  const stems = useStems();
  const on = sync.setId === setId && sync.status !== "off";
  const session = on ? sync.session : null;
  const standing = syncStanding({ joined: on, leading: sync.leading, session });
  const blocked = standing === "following" && (metronome.audioBlocked || stems.audioBlocked);
  const label = t(STANDING_KEYS[standing], { name: session?.leader.name });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant={on ? "default" : "outline"} size={compact ? "icon" : "default"} className={cn(blocked && "animate-pulse ring-2 ring-amber-500", compact && "size-10", className)} aria-label={compact ? label : undefined} title={label} data-testid="sync-control" data-state-sync={standing} />}>
        <RadioTower />
        {compact ? null : <span className="max-w-40 truncate">{label}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72" data-testid="sync-menu">
        <SyncMenuHeader on={on} session={session} />
        <DropdownMenuSeparator />
        {blocked ? (
          <DropdownMenuItem onClick={unlockSyncAudio}>
            <Volume2 />
            {t("sync.tapToHear")}
          </DropdownMenuItem>
        ) : null}
        {on ? <JoinedItems setId={setId} itemId={itemId} session={session} /> : <JoinItem setId={setId} />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The session, who leads it and who's in it. */
function SyncMenuHeader({ on, session }: { on: boolean; session: SyncSession | null }) {
  const { t } = useTranslation();
  const sync = useSync();
  const status = syncStatus({ joined: on, connecting: sync.status === "connecting", leading: sync.leading, canLead: sync.canLead, session });
  return (
    <DropdownMenuLabel className="flex flex-col gap-1">
      <span>{t("sync.title")}</span>
      <span className="text-xs font-normal text-muted-foreground">{t(STATUS_KEYS[status], { name: session?.leader.name })}</span>
      {on && sync.members.length > 0 ? (
        <span className="text-xs font-normal text-muted-foreground" data-testid="sync-members">
          {t("sync.inSync", { count: sync.members.length })} · {[...new Set(sync.members.map((member) => (member.screen ? t("screens.memberName", { name: member.name }) : member.name)))].slice(0, 6).join(", ")}
        </span>
      ) : null}
    </DropdownMenuLabel>
  );
}

/** Turning it on: within the press, so the browser lets the metronome make sound from now on. */
function JoinItem({ setId }: { setId: string }) {
  const { t } = useTranslation();
  const level = useSyncLevel();
  return (
    <DropdownMenuItem
      onClick={() => {
        unlockSyncAudio();
        setSyncLevel(level === "none" ? "line" : level, setId);
      }}
      data-testid="sync-join"
    >
      {t("sync.turnOn")}
    </DropdownMenuItem>
  );
}

/** In the session: how closely to follow, leading, the screens (present, cue, who else presents, add one, the operator's view), ending it, leaving it. */
function JoinedItems({ setId, itemId, session }: { setId: string; itemId?: string; session: SyncSession | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sync = useSync();
  const level = useSyncLevel();
  const presents = sync.leading || sync.canPresent;
  return (
    <>
      {/* How closely this device follows (issue #561): the metronome stays in time at each. */}
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground" title={t("sync.levelHint")}>
        {t("sync.follow")}
      </DropdownMenuLabel>
      <DropdownMenuRadioGroup value={level}>
        {LEVELS.map((one) => (
          <DropdownMenuRadioItem key={one} value={one} closeOnClick={false} onClick={() => setSyncLevel(one, setId)} data-testid={`sync-level-${one}`}>
            {t(`sync.levels.${one}`)}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      {sync.canLead && !sync.leading && sync.status === "on" ? <DropdownMenuItem onClick={leadSync}>{session ? t("sync.leadInstead") : t("sync.lead")}</DropdownMenuItem> : null}
      {/* Screens (issue #186): presenting the set on them, from Live, and adding one. */}
      {presents && itemId ? (
        <DropdownMenuItem disabled={!sync.canPresent} onClick={() => publishPresenting(session?.presenting ? null : { itemId, slide: 0, black: false })} data-testid="sync-present">
          <Presentation />
          {session?.presenting ? t("screens.stopPresenting") : t("screens.present")}
        </DropdownMenuItem>
      ) : null}
      {/* Cue (issue #322): someone who may move the screens on, but not present any slide - a singer. */}
      {sync.canCue && !sync.canPresent && session ? <CueItems /> : null}
      {presents ? <PresenterItems session={session} /> : null}
      {sync.canLead ? (
        <DropdownMenuItem onClick={() => void navigate({ to: "/screens", search: { setlistId: setId } })} data-testid="sync-screens">
          <MonitorUp />
          {t("screens.addScreen")}
        </DropdownMenuItem>
      ) : null}
      {/* The media operator's view (issue #269), in its own tab: Live carries on here; for whoever routes the screens too (issue #322). */}
      {sync.canLead || sync.canOperate || sync.canRoute ? (
        <DropdownMenuItem onClick={() => window.open(`/sets/${setId}/operate`, "_blank")} data-testid="sync-operator">
          <Timer />
          {t("screens.operator.open")}
        </DropdownMenuItem>
      ) : null}
      {sync.canLead && session ? (
        <DropdownMenuItem variant="destructive" onClick={endSync} title={t("sync.endConfirm")}>
          {t("sync.end")}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem onClick={() => setSyncLevel("none", setId)} data-testid="sync-leave">
        {t("sync.turnOff")}
      </DropdownMenuItem>
    </>
  );
}

/** A singer's cues (issue #322), in the order they're read. */
function CueItems() {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("screens.cue")}</DropdownMenuLabel>
      {CUES.map(([direction, to, label]) => (
        <DropdownMenuItem key={label} closeOnClick={false} onClick={() => cueScreens(direction, to)} data-testid={`sync-cue-${direction}-${to}`}>
          {t(label)}
        </DropdownMenuItem>
      ))}
    </>
  );
}

/** Who else moves the screens (issues #305, #561): whoever moves them lets someone in the set do so too, for this session. */
function PresenterItems({ session }: { session: SyncSession | null }) {
  const { t } = useTranslation();
  const sync = useSync();
  const choices = presenterChoices(sync.members, sync.me);
  if (!choices.length) return null;
  return (
    <>
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("screens.letPresent")}</DropdownMenuLabel>
      {choices.map((member) => {
        const allowed = !!session?.presenters?.some((one) => one.id === member.id);
        return (
          <DropdownMenuItem key={member.id} closeOnClick={false} onClick={() => allowPresenter(member.id, !allowed)} role="menuitemcheckbox" aria-checked={allowed} data-testid="sync-presenter">
            <Check className={cn(!allowed && "invisible")} />
            {member.name}
          </DropdownMenuItem>
        );
      })}
    </>
  );
}
