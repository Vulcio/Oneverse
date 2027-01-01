import { ANNOUNCEMENT_KINDS, ApiError, notificationText, notificationUrl, type AppNotification, type Messages } from "@oneverse/core";
import { useRouter } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { usePlanning } from "../host";

/** "5 min ago", "yesterday": how long ago, in the reader's language. */
export function ago(iso: string, language: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  for (const [unit, size] of [["day", 86_400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, "minute");
}

/**
 * Opens where a notification leads: a path stored with it, the same in both
 * apps (issue #241) - the host says where one that isn't its own goes (a
 * set or a song, in Songverse, from Planiverse).
 */
export function useOpenNotification() {
  const { links } = usePlanning();
  const router = useRouter();
  return (url: string) => {
    // A whole address is another app's page (issue #921: a presentation, in Slides).
    const whole = /^https?:\/\//.test(url) ? url : links.notification(url);
    // One of this app's own, whole: opened in place.
    const href = whole.startsWith(`${window.location.origin}/`) ? whole.slice(window.location.origin.length) : whole;
    if (/^https?:\/\//.test(href)) window.location.href = href;
    else router.history.push(href);
  };
}

/**
 * The notifications, newest first (issue #236): each opens what it's about
 * and marks itself read; a request to connect is answered right there
 * (issue #149). For the bell and the Notifications page.
 */
export function NotificationList({ items, onRead, onOpened }: { items: AppNotification[]; onRead: (ids: string[]) => void; onOpened?: () => void }) {
  const { i18n } = useTranslation();
  const open = useOpenNotification();
  const messages = i18n.getResourceBundle(i18n.language, "translation") as Messages;
  return (
    <ul className="divide-y" data-testid="notification-items">
      {items.map((item) => {
        const text = notificationText(item.kind, item.data, messages, i18n.language);
        // An announcement's link in the reader's language (issue #536); one elsewhere (the docs) opens on its own.
        const url = notificationUrl(item, i18n.language);
        const elsewhere = ANNOUNCEMENT_KINDS.includes(item.kind) && !!url && /^https?:\/\//.test(url);
        return (
          <li key={item.id} className={cn(!item.read && "bg-primary/5")} data-notification={item.kind} data-read={item.read}>
            <button
              type="button"
              className="flex w-full gap-2 px-3 py-2 text-left hover:bg-muted"
              onClick={() => {
                if (!item.read) onRead([item.id]);
                onOpened?.();
                if (url && elsewhere) window.open(url, "_blank", "noopener");
                else if (url) open(url);
              }}
            >
              <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", item.read ? "bg-transparent" : "bg-primary")} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm">{text.title}</span>
                {/* A request to connect already answered says so below instead (issue #657). */}
                {text.body && !item.data.connectionAnswer && !item.data.invitationAnswer ? <span className="block text-xs text-muted-foreground">{text.body}</span> : null}
                <span className="block text-xs text-muted-foreground">{ago(item.createdAt, i18n.language)}</span>
              </span>
            </button>
            {item.kind === "CONNECTION_REQUESTED" && item.data.connectionId ? <ConnectionAnswer connectionId={item.data.connectionId} answered={item.data.connectionAnswer} onAnswered={() => !item.read && onRead([item.id])} /> : null}
            {/* Added to a team (issue #766): in once accepted, the same way. */}
            {item.kind === "TEAM_INVITED" && item.data.invitationId ? <TeamInvitationAnswer invitationId={item.data.invitationId} answered={item.data.invitationAnswer} onAnswered={() => !item.read && onRead([item.id])} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Accept or decline a request to connect, from its notification (issue #149). */
function ConnectionAnswer({ connectionId, answered, onAnswered }: { connectionId: string; answered?: "accepted" | "declined" | "gone"; onAnswered: () => void }) {
  const { api } = usePlanning();
  return <InlineAnswer kind="connection" answered={answered} onAnswered={onAnswered} send={(accept) => (accept ? api.acceptConnection(connectionId) : api.declineConnection(connectionId))} />;
}

/** Accept or decline being added to a team (issue #766), from its notification; accepted, the app's teams are read again. */
function TeamInvitationAnswer({ invitationId, answered, onAnswered }: { invitationId: string; answered?: "accepted" | "declined" | "gone"; onAnswered: () => void }) {
  const { api } = usePlanning();
  const router = useRouter();
  return (
    <InlineAnswer
      kind="team-invitation"
      answered={answered}
      onAnswered={onAnswered}
      send={async (accept) => {
        if (!accept) return api.declineTeamInvitation(invitationId);
        await api.acceptTeamInvitation(invitationId);
        await router.invalidate();
      }}
    />
  );
}

/** Accept and Decline right in a notification; once answered (here, elsewhere, or taken back), what became of it. */
function InlineAnswer({ kind, answered, onAnswered, send }: { kind: "connection" | "team-invitation"; answered?: "accepted" | "declined" | "gone"; onAnswered: () => void; send: (accept: boolean) => Promise<unknown> }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "busy" | "accepted" | "declined" | "gone">(answered ?? "idle");
  const answer = async (accept: boolean) => {
    setState("busy");
    try {
      await send(accept);
      setState(accept ? "accepted" : "declined");
    } catch (error) {
      // Answered already (on People or Teams, or on another device), or taken back: nothing left to do.
      if (error instanceof ApiError && error.status === 404) setState("gone");
      else {
        setState("idle");
        return;
      }
    }
    onAnswered();
  };
  if (state === "accepted" || state === "declined" || state === "gone") {
    return (
      <p className="px-7 pb-2 text-xs text-muted-foreground" data-testid={`${kind}-answered`}>
        {state === "accepted" ? t(kind === "connection" ? "notifications.accepted" : "notifications.teamAccepted") : state === "declined" ? t("notifications.declined") : t(kind === "connection" ? "notifications.alreadyAnswered" : "notifications.teamGone")}
      </p>
    );
  }
  return (
    <div className="flex gap-2 px-7 pb-2">
      <Button size="sm" className="h-7" disabled={state === "busy"} onClick={() => void answer(true)} data-testid={`${kind}-accept`}>
        <Check />
        {t("notifications.accept")}
      </Button>
      <Button size="sm" variant="outline" className="h-7" disabled={state === "busy"} onClick={() => void answer(false)} data-testid={`${kind}-decline`}>
        <X />
        {t("notifications.decline")}
      </Button>
    </div>
  );
}
