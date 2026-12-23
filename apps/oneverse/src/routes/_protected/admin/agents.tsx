import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SaveAgentSettingsRequest } from "@oneverse/core";
import { McpAddress } from "@oneverse/app/components/connected-apps-card";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Label } from "@oneverse/ui/components/label";
import { FieldError } from "@oneverse/ui/components/field";
import { Textarea } from "@oneverse/ui/components/textarea";
import { apiClient } from "#/lib/api-client";

export const Route = createFileRoute("/_protected/admin/agents")({
  loader: () => apiClient.adminGetAgents(),
  component: AdminAgentsPage,
});

const hostList = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);

/**
 * Admin > Agents (issue #751): whether people may connect AI apps to their
 * Oneverse through the MCP endpoint, which apps (by their metadata
 * document's host), and whether apps without one may register themselves.
 * AGENTS_ENABLED, AGENT_CLIENT_HOSTS and AGENT_DYNAMIC_REGISTRATION set it
 * too; a saved value wins.
 */
function AdminAgentsPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const summary = Route.useLoaderData();
  const { enabled, allowedClientHosts, dynamicRegistration } = summary.settings;
  const initial = () => ({ enabled: enabled.value, hosts: allowedClientHosts.value.join("\n"), dynamicRegistration: dynamicRegistration.value });
  const [form, setForm] = useState(initial);
  useEffect(() => setForm(initial()), [summary]);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const someHosts = hostList(form.hosts).length > 0;

  const run = async (action: () => Promise<unknown>, busy: (value: boolean) => void) => {
    busy(true);
    setError(null);
    try {
      await action();
      await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      busy(false);
    }
  };

  // Only what changed is saved: a value from an env var stays the env var's.
  const changes = (): SaveAgentSettingsRequest => {
    const hosts = hostList(form.hosts);
    return {
      ...(form.enabled !== enabled.value && { enabled: form.enabled }),
      ...(hosts.join("\n") !== allowedClientHosts.value.join("\n") && { allowedClientHosts: hosts }),
      ...(form.dynamicRegistration !== dynamicRegistration.value && { dynamicRegistration: form.dynamicRegistration }),
    };
  };

  const sourceOf = (setting: { source: string; env: string }) =>
    setting.source === "database" ? t("admin.securityFromDatabase") : setting.source === "env" ? t("admin.securityFromEnv", { name: setting.env }) : t("admin.securityFromDefault", { name: setting.env });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("agents.adminTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("agents.adminDescription")}</p>
        <p className="mt-2 text-xs" data-testid="agents-source">
          <span className="font-medium">{t("admin.authSource")}: </span>
          <span className="text-muted-foreground">
            {summary.source === "database" ? t("admin.authSourceDatabase") : summary.source === "env" ? t("admin.authSourceEnv") : t("admin.authSourceNone")}
          </span>
        </p>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-2 pt-6">
          <Label>{t("agents.adminAddress")}</Label>
          <McpAddress />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("agents.adminTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 size-4" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} data-testid="agents-enabled" />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{t("agents.adminEnabled")}</span>
              <span className="text-xs text-muted-foreground">{t("agents.adminEnabledHint")}</span>
              <span className="text-xs text-muted-foreground">{sourceOf(enabled)}</span>
            </span>
          </label>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="agents-hosts">{t("agents.adminHosts")}</Label>
            <Textarea id="agents-hosts" rows={3} value={form.hosts} onChange={(event) => setForm({ ...form, hosts: event.target.value })} placeholder={"claude.ai\nchatgpt.com"} spellCheck={false} data-testid="agents-hosts" />
            <p className="text-xs text-muted-foreground">{t("agents.adminHostsHint")}</p>
            <p className="text-xs text-muted-foreground">{sourceOf(allowedClientHosts)}</p>
          </div>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={form.dynamicRegistration && !someHosts}
              disabled={someHosts}
              onChange={(event) => setForm({ ...form, dynamicRegistration: event.target.checked })}
              data-testid="agents-registration"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{t("agents.adminRegistration")}</span>
              <span className="text-xs text-muted-foreground">{someHosts ? t("agents.adminRegistrationOffWithHosts") : t("agents.adminRegistrationHint")}</span>
              <span className="text-xs text-muted-foreground">{sourceOf(dynamicRegistration)}</span>
            </span>
          </label>
        </CardContent>
      </Card>
      {error ? <FieldError>{error}</FieldError> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button onClick={() => void run(() => apiClient.adminSaveAgents(changes()), setSaving)} disabled={saving} data-testid="agents-save">
          {saving ? t("admin.authSaving") : t("admin.authSaveConfig")}
        </Button>
        {summary.source === "database" ? (
          <ConfirmButton
            label={t("admin.authClearConfig")}
            confirmLabel={t("admin.authConfirmClear")}
            busyLabel={t("admin.authClearing")}
            cancelLabel={t("admin.cancel")}
            busy={clearing}
            onConfirm={() => run(() => apiClient.adminClearAgents(), setClearing)}
          />
        ) : null}
      </div>
    </div>
  );
}
