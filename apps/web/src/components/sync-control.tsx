import { entityColor, metronomeForSong, presenterChoices, syncStanding, type BeatLevel, type SyncMember, type SyncSession, type TempoUnit } from "@oneverse/core";
import { ChevronDown, Crown, LogOut, Minus, MonitorUp, Play, Plus, Presentation, RadioTower, Smartphone, Square, Timer, Volume2, WifiOff } from "lucide-react";
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ShowOnScreenDialog } from "#/components/show-on-screen";
import { PhoneSharingDialog } from "@oneverse/operator/components/phone-sharing";
import { usePhoneSharing } from "#/lib/operator-host";
import { Avatar, AvatarFallback } from "@oneverse/ui/components/avatar";
import { Button } from "@oneverse/ui/components/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@oneverse/ui/components/collapsible";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@oneverse/ui/components/drawer";
import { ENTITY_COLOR_CLASSES } from "@oneverse/ui/components/entity-avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { useIsMobile } from "@oneverse/ui/hooks/use-mobile";
import { initials } from "@oneverse/ui/lib/initials";
import { cn } from "@oneverse/ui/lib/utils";
import { startMetronome, stopMetronome, updateMetronome, useMetronome, useMetronomeBeat } from "#/lib/metronome-engine";
import { useStems } from "#/lib/stem-engine";
import { allowPresenter, cueScreens, endSync, joinSync, leadSync, offerLead, publishPresenting, reportSilent, setSyncLevel, unlockSyncAudio, useSync, useSyncLevel } from "#/lib/sync-client";

/** The cues a singer has (issue #322), in the order they're read. */
const CUES = [
  ["previous", "item", "screens.cuePreviousItem"],
  ["previous", "section", "screens.cuePreviousSection"],
  ["next", "section", "screens.cueNextSection"],
  ["next", "item", "screens.cueNextItem"],
] as const;

/** The levels a device follows the live session to (issue #561), closest first. */
const LEVELS = ["line", "section", "song"] as const;

/** The tempo the leader's − and + move it by. */
const TEMPO_STEP = 1;

/**
 * How the button looks (issue #732): not in the session, in it with nobody
 * leading, leading, following, the leader gone, offered the lead, or unable
 * to make a sound yet.
 */
type Look = "off" | "connecting" | "nobody" | "leading" | "following" | "offline" | "offered" | "silent";

/** The song open where the button is, for the leader to start everyone's metronome at its tempo. */
export interface SyncSong {
  songId: string;
  tempo: number | null | undefined;
  tempoUnit?: TempoUnit | null;
  timeSignature?: { numerator: number; denominator: number } | null;
  metronomeBeats?: BeatLevel[] | null;
}

/**
 * The live session (issues #13, #561, #732) for a set: a button that shows
 * where this device stands - leading (filled), following someone (tinted,
 * with their initials), not in it (plain) - with a dot on the shared beat,
 * and a panel with the metronome everyone plays to at its heart: "Lead the
 * set" first, then following, who's in, the screens. A Popover on a wide
 * screen, a bottom Drawer on a phone, neither modal: the music goes on. On
 * a set's page, its songs and Live (which joins it by itself).
 */
export function SyncControl({ setId, itemId, song, compact = false, className }: { setId: string; itemId?: string; song?: SyncSong; compact?: boolean; className?: string }) {
  const { t } = useTranslation();
  const sync = useSync();
  const metronome = useMetronome();
  const stems = useStems();
  const phone = useIsMobile();
  const [open, setOpen] = useState(false);
  // Show on a screen (issue #786), beside the panel: it stays once the panel closes.
  const [showing, setShowing] = useState(false);
  // …and sharing to phones (issue #818).
  const [sharing, setSharing] = useState(false);
  const phones = usePhoneSharing(setId);
  const on = sync.setId === setId && sync.status !== "off";
  const session = on ? sync.session : null;
  const standing = syncStanding({ joined: on, leading: sync.leading, session });
  const silent = standing === "following" && (metronome.audioBlocked || stems.audioBlocked);
  // The others are told who can't hear yet (issue #732).
  useEffect(() => reportSilent(on && silent), [on, silent]);
  const offered = on && !sync.leading && !!session?.leadOffer && session.leadOffer.id === sync.me;
  const look: Look = !on
    ? "off"
    : sync.status === "connecting" && !session
      ? "connecting"
      : sync.leading
        ? "leading"
        : offered
          ? "offered"
          : silent
            ? "silent"
            : !session
              ? "nobody"
              : session.leader.online
                ? "following"
                : "offline";
  const followers = sync.members.filter((member) => !member.screen && !member.leading).length;
  const leader = session?.leader.name ?? "";
  const label = {
    off: t("sync.button"),
    connecting: t("sync.connecting"),
    nobody: t("sync.nobodyLeads"),
    leading: t("sync.youLead"),
    following: t("sync.followingShort", { name: leader }),
    offline: t("sync.offlineShort", { name: leader }),
    offered: t("sync.offeredShort"),
    silent: t("sync.silentShort"),
  }[look];
  const trigger = (
    <SyncButton look={look} label={label} leader={leader} followers={followers} compact={compact} className={className} data-state-sync={standing} data-look={look} onPress={silent ? unlockSyncAudio : undefined} />
  );
  const panel = <SyncPanel setId={setId} itemId={itemId} song={song} look={look} session={session} onDone={() => setOpen(false)} onShowOnScreen={() => setShowing(true)} onSharePhones={phones && (() => setSharing(true))} />;
  const showOnScreen = (
    <>
      <ShowOnScreenDialog setId={setId} open={showing} onOpenChange={setShowing} />
      {phones ? <PhoneSharingDialog sharing={phones} title={t("screens.phones.title")} open={sharing} onOpenChange={setSharing} /> : null}
    </>
  );

  if (phone) {
    return (
      <>
        <Drawer open={open} onOpenChange={setOpen} modal={false}>
          <DrawerTrigger render={trigger} />
          <DrawerContent className="pb-[env(safe-area-inset-bottom)]" data-testid="sync-menu">
            <DrawerTitle className="sr-only">{t("sync.title")}</DrawerTitle>
            <div className="overflow-y-auto">{panel}</div>
          </DrawerContent>
        </Drawer>
        {showOnScreen}
      </>
    );
  }
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={trigger} />
        <PopoverContent align="end" sideOffset={8} className="w-[22rem] overflow-hidden rounded-xl p-0" data-testid="sync-menu">
          {panel}
        </PopoverContent>
      </Popover>
      {showOnScreen}
    </>
  );
}

/** The button: its look, its words (or, compact, a round button with a badge), and the shared beat on a dot. */
function SyncButton({
  look,
  label,
  leader,
  followers,
  compact,
  className,
  onPress,
  ...props
}: {
  look: Look;
  label: string;
  leader: string;
  followers: number;
  compact: boolean;
  className?: string;
  onPress?: () => void;
  "data-state-sync": string;
  "data-look": Look;
} & Record<string, unknown>) {
  const live = look === "leading" || look === "following" || look === "offline" || look === "silent" || look === "offered";
  const icon = look === "offline" ? <WifiOff /> : look === "silent" ? <Volume2 /> : look === "offered" ? <Crown /> : live ? <BeatDot /> : <RadioTower />;
  const badge =
    look === "leading" ? (
      followers > 0 ? (
        <span className="absolute -right-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full border-2 border-background bg-live text-[9px] font-bold text-live-foreground tabular-nums">{followers}</span>
      ) : null
    ) : look === "following" || look === "offline" ? (
      <Initials name={leader} className="absolute -right-1 -bottom-1 size-4.5 border-2 border-background text-[8px]" />
    ) : look === "nobody" ? (
      <span className="absolute top-1 right-1 size-2 rounded-full border border-background bg-live" />
    ) : null;
  return (
    <button
      type="button"
      {...props}
      onClick={(event) => {
        // Pressed: a browser that wouldn't make a sound will from now on.
        onPress?.();
        (props.onClick as ((event: unknown) => void) | undefined)?.(event);
      }}
      aria-label={compact ? label : undefined}
      title={label}
      data-testid="sync-control"
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-full border text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4 [&_svg]:shrink-0",
        compact ? "size-10" : "h-9 pr-3 pl-2.5",
        look === "off" && "bg-background hover:bg-accent",
        look === "connecting" && "bg-background text-muted-foreground",
        look === "nobody" && "border-dashed border-live/60 bg-background text-live hover:bg-live/10",
        look === "leading" && "border-live bg-live text-live-foreground shadow-[0_0_0_3px] shadow-live/25 hover:bg-live/90",
        look === "following" && "border-live bg-live/20 text-live hover:bg-live/30",
        (look === "offline" || look === "silent") && "border-warning/60 bg-warning/10 text-warning hover:bg-warning/15",
        look === "silent" && "animate-pulse",
        look === "offered" && "animate-pulse border-live bg-live/10 text-live",
        className,
      )}
    >
      {icon}
      {compact ? (
        badge
      ) : (
        <>
          {look === "following" ? <Initials name={leader} className="-ml-1 size-5 text-[9px]" /> : null}
          <span className="max-w-40 truncate">{label}</span>
          {look === "leading" && followers > 0 ? <span className="border-l border-current/35 pl-2 tabular-nums opacity-85">{followers}</span> : null}
        </>
      )}
    </button>
  );
}

/** A dot that flashes on each beat of the metronome, bigger on the first of the bar; still when it's stopped. */
function BeatDot() {
  const beat = useMetronomeBeat();
  return (
    <span
      key={beat?.count ?? -1}
      aria-hidden
      data-testid="sync-beat"
      className={cn("size-2 rounded-full bg-current", beat ? "sync-beat" : "opacity-45", beat?.beat === 0 && "size-2.5")}
    />
  );
}

/** Someone's initials on their colour: the people in a session have no pictures here. */
function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <Avatar className={cn("size-7 rounded-full", className)}>
      <AvatarFallback className={cn("rounded-full font-semibold", ENTITY_COLOR_CLASSES[entityColor(null, name)])}>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

/** The panel's parts, top to bottom, for where this device stands. */
function SyncPanel({ setId, itemId, song, look, session, onDone, onShowOnScreen, onSharePhones }: { setId: string; itemId?: string; song?: SyncSong; look: Look; session: SyncSession | null; onDone: () => void; onShowOnScreen: () => void; onSharePhones?: () => void }) {
  const { t } = useTranslation();
  const sync = useSync();
  if (look === "off") {
    return (
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-2 font-semibold">
          <RadioTower className="size-4" />
          {t("sync.title")}
        </div>
        <p className="text-sm text-muted-foreground">{t("sync.description")}</p>
        <div className="flex flex-col gap-1">
          <Button type="button" className="h-10 bg-live text-live-foreground hover:bg-live/90" onClick={() => {
            joinSync(setId, true);
            onDone();
          }} data-testid="sync-lead">
            <Crown />
            {t("sync.lead")}
          </Button>
          <Button type="button" variant="ghost" className="h-10" onClick={() => {
            joinSync(setId);
            onDone();
          }} data-testid="sync-join">
            {t("sync.join")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      <Header look={look} session={session} />
      {look === "silent" ? (
        <Section>
          <Button type="button" className="h-10 w-full bg-warning text-white hover:bg-warning/90" onClick={unlockSyncAudio}>
            <Volume2 />
            {t("sync.tapToHear")}
          </Button>
        </Section>
      ) : null}
      {look === "offered" ? (
        <Section>
          <div className="flex gap-2">
            <Button type="button" className="h-10 flex-1 bg-live text-live-foreground hover:bg-live/90" onClick={() => {
              leadSync();
              onDone();
            }} data-testid="sync-take-lead">
              <Crown />
              {t("sync.takeLead")}
            </Button>
            <Button type="button" variant="outline" className="h-10" onClick={() => offerLead(null)} data-testid="sync-decline-lead">
              {t("sync.notNow")}
            </Button>
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">{t("sync.offeredYouHint")}</p>
        </Section>
      ) : null}
      {look === "nobody" && sync.canLead && sync.status === "on" ? (
        <Section>
          <Button type="button" className="h-10 w-full bg-live text-live-foreground hover:bg-live/90" onClick={() => {
            leadSync();
            onDone();
          }} data-testid="sync-lead">
            <Crown />
            {t("sync.lead")}
          </Button>
          <p className="mt-2 text-center text-xs text-muted-foreground">{t("sync.leadHint")}</p>
        </Section>
      ) : null}
      {session ? <SharedMetronome session={session} song={song} /> : null}
      {sync.leading ? null : <FollowLevel setId={setId} session={session} />}
      <People session={session} />
      <ScreensRow setId={setId} itemId={itemId} session={session} onDone={onDone} onShowOnScreen={onShowOnScreen} onSharePhones={onSharePhones} />
      <div className="flex gap-2 border-t px-4 py-3">
        {sync.leading ? (
          <ConfirmEnd onEnd={() => {
            endSync();
            onDone();
          }} />
        ) : sync.canLead && sync.status === "on" && session && look !== "offered" ? (
          <Button type="button" variant="outline" className="flex-1" onClick={() => {
            leadSync();
            onDone();
          }} data-testid="sync-lead">
            <Crown />
            {t("sync.leadInstead")}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          className="flex-1"
          onClick={() => {
            setSyncLevel("none", setId);
            onDone();
          }}
          title={t("sync.turnOff")}
          data-testid="sync-leave"
        >
          <LogOut />
          {t("sync.leave")}
        </Button>
      </div>
    </div>
  );
}

/** "End for everyone": a second press confirms, everyone's metronome stops. */
function ConfirmEnd({ onEnd }: { onEnd: () => void }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      className="flex-1 text-destructive hover:text-destructive"
      onClick={() => (asking ? onEnd() : setAsking(true))}
      onBlur={() => setAsking(false)}
      title={t("sync.endConfirm")}
      data-testid="sync-end"
    >
      {asking ? t("sync.endConfirm") : t("sync.endForEveryone")}
    </Button>
  );
}

function Section({ title, aside, children, className }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("border-t px-4 py-3 first:border-t-0", className)}>
      {title ? (
        <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          <span>{title}</span>
          {aside ? <span className="text-xs font-normal tracking-normal normal-case">{aside}</span> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** Where this device stands, in colour: leading, following whom, the leader gone, nobody leading, or connecting. */
function Header({ look, session }: { look: Look; session: SyncSession | null }) {
  const { t } = useTranslation();
  const sync = useSync();
  const leader = session?.leader.name ?? "";
  const followers = sync.members.filter((member) => !member.screen && !member.leading).length;
  const people = sync.members.filter((member) => !member.screen).length;
  const [title, hint, tone]: [string, string, "live" | "tint" | "warn" | "plain"] =
    look === "leading"
      ? [t("sync.leading"), followers ? t("sync.leadingHint", { count: followers }) : t("sync.leadingAlone"), "live"]
      : look === "offered"
        ? [t("sync.offeredYou", { name: leader }), t("sync.followingHint"), "tint"]
        : look === "following" || look === "silent"
          ? [t("sync.followingShort", { name: leader }), t("sync.followingHint"), look === "silent" ? "warn" : "tint"]
          : look === "offline"
            ? [t("sync.leaderOfflineTitle", { name: leader }), t("sync.leaderOfflineHint"), "warn"]
            : look === "nobody"
              ? [sync.canLead ? t("sync.noLeader") : t("sync.waitingForLeader"), t("sync.nobodyLeadsHint", { count: people }), "warn"]
              : [t("sync.title"), t("sync.connecting"), "plain"];
  return (
    <div
      className={cn(
        "flex items-center gap-3 px-4 py-3",
        tone === "live" && "bg-live text-live-foreground",
        tone === "tint" && "bg-live/10 text-live",
        tone === "warn" && "bg-warning/10 text-warning",
      )}
      data-testid="sync-header"
    >
      {look === "leading" ? (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/20">
          <Crown className="size-4.5" />
        </span>
      ) : session ? (
        <Initials name={leader} className="size-9 text-sm" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-warning/15">
          <RadioTower className="size-4.5" />
        </span>
      )}
      <div className="min-w-0">
        <div className="truncate font-semibold leading-tight">{title}</div>
        <div className="text-xs opacity-85">{hint}</div>
      </div>
    </div>
  );
}

/**
 * The metronome everyone plays to (issues #13, #732): the leader starts and
 * stops it for everyone, moves its tempo and counts everyone in; the others
 * see the same beat, their sound and volume their own.
 */
function SharedMetronome({ session, song }: { session: SyncSession; song?: SyncSong }) {
  const { t } = useTranslation();
  const sync = useSync();
  const metronome = useMetronome();
  const beat = useMetronomeBeat();
  const leading = sync.leading;
  const shared = session.metronome;
  const settings = leading ? metronome.settings : (shared?.settings ?? null);
  const playing = leading ? metronome.playing : !!shared?.playing;
  const startable = leading && (metronome.playing || !!song?.tempo || !!metronome.settings.tempo);
  const press = () => {
    if (metronome.playing) return stopMetronome();
    if (song?.tempo) return startMetronome(metronomeForSong(metronome.settings, { tempo: song.tempo, tempoUnit: song.tempoUnit, timeSignature: song.timeSignature, beats: song.metronomeBeats }), song.songId);
    startMetronome();
  };
  const numerator = settings?.numerator ?? 4;
  return (
    <Section title={t("sync.metronome")} aside={leading ? null : t("sync.metronomeBy", { name: session.leader.name })}>
      <div className="flex items-center gap-3" data-testid="sync-metronome">
        {leading ? (
          <button
            type="button"
            onClick={press}
            disabled={!startable}
            aria-label={playing ? t("metronome.stop") : t("metronome.start")}
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-full [&_svg]:size-4.5",
              playing ? "bg-live text-live-foreground" : "border bg-background text-foreground hover:bg-accent",
              "disabled:opacity-40",
            )}
            data-testid="sync-metronome-play"
          >
            {playing ? <Square className="fill-current" /> : <Play className="fill-current" />}
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          {settings ? (
            <>
              <div className="text-3xl leading-none font-bold tabular-nums">
                {settings.tempo}
                <span className="ml-1 text-xs font-medium text-muted-foreground">{t("metronome.bpm")}</span>
              </div>
              <div className="mt-1 truncate text-xs text-muted-foreground">
                {settings.numerator}/{settings.denominator}
                {session.stems?.title ? ` · ${session.stems.title}` : ""}
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{t("sync.noTempo")}</p>
          )}
        </div>
        {leading ? (
          <div className="flex gap-1.5">
            <Button type="button" variant="outline" size="icon" className="rounded-full" aria-label={t("metronome.slower")} onClick={() => updateMetronome({ tempo: metronome.settings.tempo - TEMPO_STEP })}>
              <Minus />
            </Button>
            <Button type="button" variant="outline" size="icon" className="rounded-full" aria-label={t("metronome.faster")} onClick={() => updateMetronome({ tempo: metronome.settings.tempo + TEMPO_STEP })}>
              <Plus />
            </Button>
          </div>
        ) : (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-live/10 px-2 py-1 text-[11px] text-live [&_svg]:size-3.5">
            <Volume2 />
            {t("sync.yourSound")}
          </span>
        )}
      </div>
      {settings ? (
        <div className="mt-3 flex gap-1.5" aria-hidden>
          {Array.from({ length: numerator }, (_, index) => (
            <span key={index} className={cn("h-2 flex-1 rounded-full bg-muted", index === 0 && "bg-live/30", playing && beat && !beat.countIn && beat.beat === index && "bg-live")} />
          ))}
        </div>
      ) : null}
      {leading ? (
        <label className="mt-3 flex cursor-pointer items-center justify-between gap-2 text-xs text-muted-foreground" title={t("sync.countInHint")}>
          <span>{t("sync.countIn")}</span>
          <input
            type="checkbox"
            checked={metronome.settings.countIn > 0}
            onChange={(event) => updateMetronome({ countIn: event.target.checked ? 1 : 0 })}
            className="size-4 accent-[var(--live)]"
            data-testid="sync-count-in"
          />
        </label>
      ) : null}
    </Section>
  );
}

/** How closely this device follows (issue #561): the leader's song, and the slides whoever moves the screens puts up - an operator too. */
function FollowLevel({ setId, session }: { setId: string; session: SyncSession | null }) {
  const { t } = useTranslation();
  const level = useSyncLevel();
  const screensBy = session?.screens && session.screens.id !== session.leader.id ? session.screens.name : null;
  return (
    <Section title={t("sync.follow")}>
      <div role="radiogroup" aria-label={t("sync.follow")} className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {LEVELS.map((one) => (
          <button
            key={one}
            type="button"
            role="radio"
            aria-checked={level === one}
            title={t(`sync.levels.${one}`)}
            onClick={() => setSyncLevel(one, setId)}
            className={cn("rounded-md px-1 py-1.5 text-xs text-muted-foreground", level === one && "bg-background font-semibold text-foreground shadow-sm")}
            data-testid={`sync-level-${one}`}
          >
            {t(`sync.levelsShort.${one}`)}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {screensBy ? t("sync.followScreensBy", { leader: session!.leader.name, name: screensBy }) : t("sync.followHint")} {t("sync.levelHint")}
      </p>
    </Section>
  );
}

/** Who's in the session (issue #732): who leads, who can't hear yet; the leader hands them the lead, whoever presents lets them present too. */
function People({ session }: { session: SyncSession | null }) {
  const { t } = useTranslation();
  const sync = useSync();
  if (sync.members.length === 0) return null;
  const presents = sync.leading || sync.canPresent;
  const mayPresentToo = new Set(presents ? presenterChoices(sync.members, sync.me).map((member) => member.id) : []);
  // Each person once (on two devices, still one), then the screens.
  const people = [...new Map(sync.members.filter((member) => !member.screen).map((member) => [member.id, member])).values()].sort((a, b) => Number(b.leading) - Number(a.leading));
  const screens = sync.members.filter((member) => member.screen);
  const offer = session?.leadOffer;
  return (
    <Section title={t("sync.people")} aside={<span data-testid="sync-members">{t("sync.inSync", { count: sync.members.length })}</span>}>
      <ul className="flex flex-col gap-0.5" aria-label={t("sync.people")}>
        {people.map((member) => (
          <Person key={member.id} member={member} me={member.id === sync.me}>
            {sync.leading && member.canLead && member.id !== sync.me && !member.leading ? (
              offer?.id === member.id ? (
                <button type="button" onClick={() => offerLead(null)} className="rounded-full bg-live/10 px-2 py-0.5 text-[11px] text-live" data-testid="sync-offer-back">
                  {t("sync.offered", { name: member.name })} · {t("sync.takeBack")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => offerLead(member.id)}
                  aria-label={t("sync.handLead", { name: member.name })}
                  title={t("sync.handLead", { name: member.name })}
                  className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-3.5"
                  data-testid="sync-offer"
                >
                  <Crown />
                </button>
              )
            ) : null}
            {mayPresentToo.has(member.id) ? <PresenterToggle member={member} session={session} /> : null}
          </Person>
        ))}
      </ul>
      {screens.length ? (
        <p className="mt-1 truncate text-xs text-muted-foreground">
          <MonitorUp className="mr-1 inline size-3.5" />
          {screens.map((screen) => t("screens.memberName", { name: screen.name })).join(", ")}
        </p>
      ) : null}
    </Section>
  );
}

function Person({ member, me, children }: { member: SyncMember; me: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const state = member.leading ? t("sync.leads") : member.silent ? t("sync.silent") : member.canLead ? t("sync.canLead") : null;
  return (
    <li className="flex items-center gap-2.5 py-1" data-testid="sync-person">
      <span className="relative">
        <Initials name={member.name} />
        {member.silent ? <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-popover bg-warning" /> : null}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">
          {member.name}
          {me ? <span className="font-normal text-muted-foreground"> ({t("sync.you")})</span> : null}
        </div>
        {state ? <div className={cn("text-[11px] text-muted-foreground", member.silent && "text-warning", member.leading && "text-live")}>{state}</div> : null}
      </div>
      {children}
    </li>
  );
}

/** Whoever moves the screens lets this person move them too, or no longer (issues #305, #561). */
function PresenterToggle({ member, session }: { member: SyncMember; session: SyncSession | null }) {
  const { t } = useTranslation();
  const allowed = !!session?.presenters?.some((one) => one.id === member.id);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={allowed}
      onClick={() => allowPresenter(member.id, !allowed)}
      title={t("screens.letPresent")}
      className={cn("flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] [&_svg]:size-3.5", allowed ? "border-transparent bg-live/10 text-live" : "text-muted-foreground hover:bg-accent")}
      data-testid="sync-presenter"
    >
      <Presentation />
      {t("sync.presents")}
    </button>
  );
}

/** The screens (issues #186, #269, #322): present, a singer's cues, adding one, the operator's view - folded into one row. */
function ScreensRow({ setId, itemId, session, onDone, onShowOnScreen, onSharePhones }: { setId: string; itemId?: string; session: SyncSession | null; onDone: () => void; onShowOnScreen: () => void; onSharePhones?: () => void }) {
  const { t } = useTranslation();
  const sync = useSync();
  const presents = sync.leading || sync.canPresent;
  const cues = !!sync.canCue && !sync.canPresent && !!session;
  const items: ReactElement[] = [];
  if (presents && itemId)
    items.push(
      <RowButton key="present" disabled={!sync.canPresent} onClick={() => {
          publishPresenting(session?.presenting ? null : { itemId, slide: 0, black: false });
          onDone();
        }} testId="sync-present">
        <Presentation />
        {session?.presenting ? t("screens.stopPresenting") : t("screens.present")}
      </RowButton>,
    );
  if (cues)
    for (const [direction, to, key] of CUES)
      items.push(
        <RowButton key={key} onClick={() => cueScreens(direction, to)} testId={`sync-cue-${direction}-${to}`}>
          {t(key)}
        </RowButton>,
      );
  if (sync.canLead)
    items.push(
      <RowButton key="add" onClick={() => {
          onDone();
          onShowOnScreen();
        }} testId="sync-screens">
        <MonitorUp />
        {t("screens.showOn.title")}
      </RowButton>,
    );
  // No screen in the room (issue #818): on everyone's phone.
  if (onSharePhones && (sync.canLead || sync.canOperate))
    items.push(
      <RowButton key="phones" onClick={() => {
          onDone();
          onSharePhones();
        }} testId="sync-phones">
        <Smartphone />
        {t("screens.phones.title")}
      </RowButton>,
    );
  // The media operator's view (issue #269), in its own tab: Live carries on here.
  if (sync.canLead || sync.canOperate || sync.canRoute)
    items.push(
      <RowButton key="operator" onClick={() => {
          onDone();
          window.open(`/sets/${setId}/operate`, "_blank");
        }} testId="sync-operator">
        <Timer />
        {t("screens.operator.open")}
      </RowButton>,
    );
  if (!items.length) return null;
  // Open from the start where it's what they came for: for whoever can't lead the set (a singer's cues, the desk's operator view), presenting from Live.
  return (
    <Collapsible defaultOpen={!sync.canLead || (presents && !!itemId)} className="border-t px-2 py-1">
      <CollapsibleTrigger data-testid="sync-screens-row" className="group flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-sm hover:bg-accent [&_svg]:size-4">
        <MonitorUp />
        <span className="flex-1 text-left">{t("sync.screens")}</span>
        {session?.screens ? <span className="truncate text-xs text-muted-foreground">{session.screens.name}</span> : null}
        <ChevronDown className="transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col pb-1">{items}</CollapsibleContent>
    </Collapsible>
  );
}

function RowButton({ onClick, disabled, testId, children }: { onClick: () => void; disabled?: boolean; testId: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex items-center gap-2.5 rounded-md py-2 pr-2 pl-8 text-left text-sm hover:bg-accent disabled:opacity-50 [&_svg]:size-4" data-testid={testId}>
      {children}
    </button>
  );
}
