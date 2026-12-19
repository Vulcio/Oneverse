import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Check, PencilLine, ShieldAlert, UserRound } from "lucide-react";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Skeleton } from "@oneverse/ui/components/skeleton";
import { getApiUrl } from "../public-env";

interface OutsideApp {
  name: string;
  /** Where its Client ID Metadata Document lives (issue #751): the host it proved it's at. Null for an app that registered itself. */
  host: string | null;
}

/** An app's client ID is its metadata document's https address when it has one; a self-registered app's is a random string. */
function verifiedHost(clientId: string): string | null {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" ? url.host : null;
  } catch {
    return null;
  }
}

/**
 * Allowing or refusing an outside app - an AI agent connecting through
 * Oneverse's MCP endpoint (issue #751) - to act as the person signed in.
 * The OAuth provider sends them here with its signed query; the answer goes
 * back to it, which sends them on to the app.
 */
export function ConsentCard({ clientId, scope, displayName }: { clientId: string | undefined; scope: string | undefined; displayName: string }) {
  const { t } = useTranslation();
  const scopes = (scope ?? "").split(" ");
  const [app, setApp] = useState<OutsideApp | null>(null);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<"allow" | "deny" | null>(null);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    fetch(`${getApiUrl()}/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`, { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const client = (await response.json()) as { client_name?: string };
        const host = verifiedHost(clientId);
        if (!cancelled) setApp({ name: client.client_name || host || t("agents.unverified"), host });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [clientId, t]);

  async function answer(accept: boolean) {
    setSending(accept ? "allow" : "deny");
    try {
      const response = await fetch(`${getApiUrl()}/api/auth/oauth2/consent`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        // The provider's signed query exactly as it came, not as the router parsed it.
        body: JSON.stringify({ accept, oauth_query: window.location.search.replace(/^\?/, "") }),
      });
      if (!response.ok) throw new Error(String(response.status));
      const { url } = (await response.json()) as { url: string };
      window.location.assign(url);
    } catch {
      setSending(null);
      setFailed(true);
    }
  }

  if (!clientId || (failed && !app)) {
    return (
      <Card className="w-full max-w-md" data-testid="consent-expired">
        <CardHeader>
          <CardTitle>{t("agents.consentExpired")}</CardTitle>
        </CardHeader>
      </Card>
    );
  }

  if (!app) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </CardHeader>
      </Card>
    );
  }

  const rights = [
    scopes.includes("oneverse:read") ? { icon: BookOpen, text: t("agents.consentRead") } : null,
    scopes.includes("oneverse:write") ? { icon: PencilLine, text: t("agents.consentWrite", { app: app.name }) } : null,
    scopes.includes("profile") ? { icon: UserRound, text: t("agents.consentProfile") } : null,
    scopes.includes("offline_access") ? { icon: Check, text: t("agents.consentOffline") } : null,
  ].filter((right) => right !== null);

  return (
    <Card className="w-full max-w-md" data-testid="consent-card">
      <CardHeader>
        <CardTitle>{t("agents.consentTitle", { app: app.name })}</CardTitle>
        {app.host ? <CardDescription>{t("agents.consentFrom", { host: app.host })}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {app.host ? null : (
          <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-3" data-testid="consent-unverified">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            {t("agents.consentUnverified", { app: app.name })}
          </p>
        )}
        <p>{t("agents.consentIntro", { app: app.name, name: displayName })}</p>
        <ul className="flex flex-col gap-2">
          {rights.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-2">
              <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">{t(scopes.includes("oneverse:write") ? "agents.consentNeverWrite" : "agents.consentNever")}</p>
        <p className="text-muted-foreground">{t("agents.consentRemoveLater")}</p>
        {failed ? (
          <p className="text-destructive" role="alert">
            {t("agents.consentFailed", { app: app.name })}
          </p>
        ) : null}
      </CardContent>
      <CardFooter className="flex justify-end gap-2">
        <Button variant="outline" disabled={sending !== null} onClick={() => answer(false)}>
          {t("agents.deny")}
        </Button>
        <Button disabled={sending !== null} onClick={() => answer(true)} data-testid="consent-allow">
          {sending === "allow" ? t("agents.allowing") : t("agents.allow")}
        </Button>
      </CardFooter>
    </Card>
  );
}
