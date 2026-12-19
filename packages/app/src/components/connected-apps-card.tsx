import type { ApiClient, ConnectedApp } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bot, Check, Copy } from "lucide-react";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { FieldError } from "@oneverse/ui/components/field";
import { Skeleton } from "@oneverse/ui/components/skeleton";
import { getApiUrl } from "../public-env";

/** The address an AI app connects to (issue #751): the API's MCP endpoint. */
function mcpAddress(): string {
  return `${getApiUrl()}/mcp`;
}

/** The address, with a button that copies it. */
export function McpAddress() {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const address = mcpAddress();
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-2 py-1.5 text-xs" data-testid="mcp-address">
        {address}
      </code>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          void navigator.clipboard?.writeText(address).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          });
        }}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? t("agents.copied") : t("agents.copyAddress")}
      </Button>
    </div>
  );
}

/**
 * The AI apps someone let use their Oneverse (issue #751), each removable:
 * removing one revokes its tokens at once. Shown with the address to add a
 * new one.
 */
export function ConnectedAppsCard({ api }: { api: ApiClient }) {
  const { t, i18n } = useTranslation();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listConnectedApps()
      .then((list) => !cancelled && setApps(list))
      .catch(() => !cancelled && setApps([]));
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function remove(clientId: string) {
    setError(null);
    setRemoving(clientId);
    try {
      await api.removeConnectedApp(clientId);
      setApps((list) => list?.filter((app) => app.clientId !== clientId) ?? null);
    } catch {
      setError(t("agents.removeFailed"));
    } finally {
      setRemoving(null);
    }
  }

  const date = (value: string) => new Date(value).toLocaleDateString(i18n.language);

  return (
    <Card data-testid="connected-apps">
      <CardHeader>
        <CardTitle className="text-sm">{t("agents.connectedApps")}</CardTitle>
        <CardDescription>{t("agents.connectedAppsDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {apps === null ? (
          <div className="flex flex-col gap-2" role="status" aria-label={t("common.loading")}>
            <Skeleton className="h-5 w-2/3" />
          </div>
        ) : apps.length > 0 ? (
          <ul className="flex flex-col divide-y">
            {apps.map((app) => (
              <li key={app.clientId} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" data-testid="connected-app">
                <div className="flex min-w-0 items-center gap-3">
                  <Bot className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {app.name}
                      {app.host ? <span className="text-xs font-normal text-muted-foreground">{app.host}</span> : null}
                      {app.verified ? null : <Badge variant="outline">{t("agents.unverified")}</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[t(app.scopes.includes("oneverse:write") ? "agents.canWrite" : "agents.canRead"), t("agents.connectedOn", { date: date(app.connectedAt) }), app.lastUsedAt ? t("agents.lastUsed", { date: date(app.lastUsedAt) }) : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </div>
                <ConfirmButton
                  label={t("agents.remove")}
                  confirmLabel={t("agents.removeConfirm")}
                  busyLabel={t("agents.removing")}
                  cancelLabel={t("admin.cancel")}
                  busy={removing === app.clientId}
                  onConfirm={() => remove(app.clientId)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("agents.noConnectedApps")}</p>
        )}
        <div className="flex flex-col gap-2 border-t pt-4">
          <p className="text-sm">{t("agents.connectHint")}</p>
          <McpAddress />
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
    </Card>
  );
}
