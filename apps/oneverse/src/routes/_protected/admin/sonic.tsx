import type { SaveStemSeparationSettingsRequest, StemSeparationTest } from "@oneverse/core";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { docsPageUrl } from "@oneverse/app/docs";
import { Badge } from "@oneverse/ui/components/badge";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { apiClient } from "#/lib/api-client";
import { appAddresses } from "#/lib/apps";
import { FieldError } from "@oneverse/ui/components/field";

export const Route = createFileRoute("/_protected/admin/sonic")({
  loader: async () => {
    const [summary, servers] = await Promise.all([apiClient.adminGetStemSeparation(), apiClient.adminListSonicServers()]);
    return { summary, servers };
  },
  component: AdminSonicPage,
});

/** What the server says of one of its features: there, missing, or not known (no server, no answer yet). */
type Offer = "ready" | "missing" | null;

/**
 * Admin > Songverse Sonic (issues #63 and #1091): the instance's Sonic
 * server - its address and key - then a card for each thing it does: turned
 * on here on its own, its settings, whether the server has it, and who may
 * use it, which is a right of its own in Admin > Roles (issue #160). A new
 * feature of Sonic's gets a card. The server is optional: teams and
 * organisations may connect their own when allowed here (issue #300),
 * listed below.
 */
function AdminSonicPage() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { summary, servers } = Route.useLoaderData();
  const initial = () => ({
    apiUrl: summary.apiUrl ?? "",
    apiKey: "",
    fastModel: summary.fastModel,
    hqModel: summary.hqModel,
    hqEnabled: summary.hqEnabled,
    monthlyLimit: summary.monthlyLimit === null ? "" : String(summary.monthlyLimit),
    ownServers: summary.ownServers,
    ownServersPrivate: summary.ownServersPrivate,
    stemsEnabled: summary.stemsEnabled,
    sheetsEnabled: summary.sheetsEnabled,
  });
  const [form, setForm] = useState(initial);
  useEffect(() => setForm(initial()), [summary]);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<StemSeparationTest | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, setBusy: (busy: boolean) => void) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await router.invalidate();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function save() {
    // Only what changed: the rest keeps coming from where it does. The key is sent only when one's typed.
    const change: SaveStemSeparationSettingsRequest = {};
    if (form.apiUrl.trim() !== (summary.apiUrl ?? "")) change.apiUrl = form.apiUrl.trim() || null;
    if (form.apiKey) change.apiKey = form.apiKey;
    if (form.fastModel.trim() !== summary.fastModel) change.fastModel = form.fastModel.trim() || null;
    if (form.hqModel.trim() !== summary.hqModel) change.hqModel = form.hqModel.trim() || null;
    if (form.hqEnabled !== summary.hqEnabled) change.hqEnabled = form.hqEnabled;
    const limit = form.monthlyLimit.trim() ? Number(form.monthlyLimit) : null;
    if (limit !== summary.monthlyLimit) change.monthlyLimit = limit;
    if (form.ownServers !== summary.ownServers) change.ownServers = form.ownServers;
    if (form.ownServersPrivate !== summary.ownServersPrivate) change.ownServersPrivate = form.ownServersPrivate;
    if (form.stemsEnabled !== summary.stemsEnabled) change.stemsEnabled = form.stemsEnabled;
    if (form.sheetsEnabled !== summary.sheetsEnabled) change.sheetsEnabled = form.sheetsEnabled;
    void run(() => apiClient.adminSaveStemSeparation(change), setSaving);
  }

  async function testConnection() {
    setTesting(true);
    setTest(null);
    try {
      setTest(await apiClient.adminTestStemSeparation());
    } catch (err) {
      setTest({ ok: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  }
  // Asked when the page opens and after a save, so each card says whether the server has it.
  useEffect(() => {
    setTest(null);
    if (summary.configured) void testConnection();
  }, [summary]);

  const health = test?.ok ? test.health : null;
  const analysis = health?.analysis as { enabled?: boolean } | undefined;
  const offers: Record<"stems" | "analysis" | "sheets", Offer> = !test?.ok
    ? { stems: null, analysis: null, sheets: null }
    : { stems: "ready", analysis: analysis?.enabled === false || test.beats === false ? "missing" : "ready", sheets: test.converter ? "ready" : "missing" };
  const state = (on: boolean, offer: Offer) =>
    !on ? (
      <Badge variant="muted">{t("admin.sonicOff")}</Badge>
    ) : offer === "ready" ? (
      <Badge variant="success">{t("admin.sonicReady")}</Badge>
    ) : offer === "missing" ? (
      <Badge variant="warning">{t("admin.sonicMissing")}</Badge>
    ) : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("admin.sonicTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("admin.sonicDescription")}</p>
        <p className="mt-2 text-xs" data-testid="stem-source">
          <span className="font-medium">{t("admin.authSource")}: </span>
          <span className="text-muted-foreground">
            {summary.source === "database" ? t("admin.authSourceDatabase") : summary.source === "env" ? t("admin.authSourceEnv") : t("admin.authSourceNone")}
          </span>
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("admin.sonicServer")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("admin.stemServerOptional")}</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stem-api-url">{t("admin.stemApiUrl")}</Label>
            <Input id="stem-api-url" type="url" value={form.apiUrl} onChange={(event) => setForm({ ...form, apiUrl: event.target.value })} placeholder="https://sonic.example.com" />
            <span className="text-xs text-muted-foreground">{t("admin.stemApiUrlHint")}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stem-api-key">{t("admin.stemApiKey")}</Label>
            <Input
              id="stem-api-key"
              type="password"
              autoComplete="off"
              value={form.apiKey}
              onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
              placeholder={summary.hasKey ? t("admin.stemApiKeyKeep") : ""}
            />
            <span className="text-xs text-muted-foreground">{t("admin.stemApiKeyNone")}</span>
          </div>
          {summary.hasKey && !summary.signedCallbacks ? <p className="text-xs text-muted-foreground">{t("admin.stemUnsignedCallbacks")}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => void testConnection()} disabled={testing || !summary.apiUrl} data-testid="stem-test">
              {testing ? t("admin.stemTesting") : t("admin.stemTest")}
            </Button>
            {test ? (
              <span className={test.ok ? "text-sm text-muted-foreground" : "text-sm text-destructive"} data-testid="stem-test-result">
                {test.ok ? `${t("admin.stemTestOk", { models: test.models.models.join(", ") })}${test.converter ? `. ${t("admin.stemTestConverter", { version: test.converter })}` : ""}` : t("admin.stemTestFailed", { error: test.error })}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <FeatureCard id="stems" title={t("admin.stemTitle")} description={t("admin.stemDescription")} state={state(summary.stemsEnabled, offers.stems)}>
        <UsedFor checked={form.stemsEnabled} onChange={(stemsEnabled) => setForm({ ...form, stemsEnabled })} label={t("admin.sonicStemsOn")} testId="sonic-stems-enabled" />
        {form.stemsEnabled ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="stem-fast-model">{t("admin.stemFastModel")}</Label>
                <Input id="stem-fast-model" value={form.fastModel} onChange={(event) => setForm({ ...form, fastModel: event.target.value })} className="max-w-60" />
                <span className="text-xs text-muted-foreground">{t("admin.stemFastModelHint")}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="stem-hq-model">{t("admin.stemHqModel")}</Label>
                <Input id="stem-hq-model" value={form.hqModel} disabled={!form.hqEnabled} onChange={(event) => setForm({ ...form, hqModel: event.target.value })} className="max-w-60" />
                <span className="text-xs text-muted-foreground">{t("admin.stemHqModelHint")}</span>
              </div>
            </div>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 size-4" checked={form.hqEnabled} onChange={(event) => setForm({ ...form, hqEnabled: event.target.checked })} data-testid="stem-hq-enabled" />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{t("admin.stemHqEnabled")}</span>
                <span className="text-xs text-muted-foreground">{t("admin.stemHqEnabledHint")}</span>
              </span>
            </label>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stem-limit">{t("admin.stemMonthlyLimit")}</Label>
              <Input id="stem-limit" type="number" min={1} value={form.monthlyLimit} onChange={(event) => setForm({ ...form, monthlyLimit: event.target.value })} className="max-w-40" />
              <span className="text-xs text-muted-foreground">{t("admin.stemMonthlyLimitHint")}</span>
            </div>
          </>
        ) : null}
        <Grants>{t("admin.stemGrantsByRole")}</Grants>
      </FeatureCard>

      <FeatureCard id="analysis" title={t("admin.sonicAnalysis")} description={t("admin.sonicAnalysisDescription")} state={state(summary.stemsEnabled, offers.analysis)}>
        <p className="text-sm text-muted-foreground">{t("admin.sonicAnalysisWithStems")}</p>
        {offers.analysis === "missing" ? <p className="text-sm text-muted-foreground">{t("admin.sonicAnalysisMissing")}</p> : null}
        {offers.analysis === "ready" && test?.ok && test.chords !== null ? <p className="text-sm text-muted-foreground">{t(test.chords ? "admin.sonicChordsOn" : "admin.sonicChordsOff")}</p> : null}
      </FeatureCard>

      <FeatureCard id="sheets" title={t("admin.sonicSheets")} description={t("admin.sonicSheetsDescription")} state={state(summary.sheetsEnabled, offers.sheets)}>
        <UsedFor checked={form.sheetsEnabled} onChange={(sheetsEnabled) => setForm({ ...form, sheetsEnabled })} label={t("admin.sonicSheetsOn")} testId="sonic-sheets-enabled" />
        {offers.sheets === "missing" ? (
          <p className="text-sm text-muted-foreground">
            {t("admin.sonicSheetsMissing")}{" "}
            <a href={docsPageUrl("sonic", i18n.language)} target="_blank" rel="noopener" className="underline">
              {t("sonicServer.howTo")}
            </a>
          </p>
        ) : null}
        <Grants>{t("admin.sonicSheetsGrants")}</Grants>
        <p className="text-sm text-muted-foreground">
          {t("admin.sonicSheetsFeature")}{" "}
          <Link to="/admin/features" className="underline">
            {t("nav.adminFeatures")}
          </Link>
        </p>
      </FeatureCard>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("admin.stemOwnTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 size-4" checked={form.ownServers} onChange={(event) => setForm({ ...form, ownServers: event.target.checked })} data-testid="stem-own-servers" />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{t("admin.stemOwnServers")}</span>
              <span className="text-xs text-muted-foreground">{t("admin.stemOwnServersHint")}</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={form.ownServersPrivate}
              disabled={!form.ownServers}
              onChange={(event) => setForm({ ...form, ownServersPrivate: event.target.checked })}
              data-testid="stem-own-private"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{t("admin.stemOwnPrivate")}</span>
              <span className="text-xs text-muted-foreground">{t("admin.stemOwnPrivateHint")}</span>
            </span>
          </label>
          <div className="flex flex-col gap-1.5" data-testid="stem-own-list">
            <span className="text-sm font-medium">{t("admin.stemOwnList")}</span>
            {servers.length === 0 ? (
              <span className="text-sm text-muted-foreground">{t("admin.stemOwnNone")}</span>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {servers.map((server) => (
                  <li key={server.id} className="flex flex-wrap items-baseline gap-x-2">
                    {/* Its server is set up on its page in Songverse. */}
                    <a href={`${appAddresses().songverse}/${server.owner.kind === "team" ? "teams" : "organizations"}/${server.owner.id}`} className="font-medium hover:underline">
                      {server.owner.name}
                    </a>
                    <span className="truncate text-muted-foreground">{server.apiUrl}</span>
                    <span className="text-xs text-muted-foreground">{t("admin.stemOwnSeparations", { count: server.separations })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {error ? (
        <FieldError>
          {error}
        </FieldError>
      ) : null}
      <div className="flex items-center justify-between">
        <Button onClick={save} disabled={saving} data-testid="stem-save">
          {saving ? t("admin.authSaving") : t("admin.authSaveConfig")}
        </Button>
        {summary.source === "database" ? (
          <ConfirmButton
            label={t("admin.authClearConfig")}
            confirmLabel={t("admin.authConfirmClear")}
            busyLabel={t("admin.authClearing")}
            cancelLabel={t("admin.cancel")}
            busy={clearing}
            onConfirm={async () => void (await run(() => apiClient.adminClearStemSeparation(), setClearing))}
          />
        ) : null}
      </div>
    </div>
  );
}

/** One of the things the server does: what it is, whether it's there, its settings. */
function FeatureCard({ id, title, description, state, children }: { id: string; title: string; description: string; state: ReactNode; children: ReactNode }) {
  return (
    <Card data-testid={`sonic-${id}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          {title}
          {state}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

function UsedFor({ checked, onChange, label, testId }: { checked: boolean; onChange: (checked: boolean) => void; label: string; testId: string }) {
  return (
    <label className="flex items-center gap-3">
      <input type="checkbox" className="size-4" checked={checked} onChange={(event) => onChange(event.target.checked)} data-testid={testId} />
      <span className="text-sm font-medium">{label}</span>
    </label>
  );
}

/** Who can use a feature: its own right, given in Admin > Roles. */
function Grants({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{t("admin.stemGrants")}: </span>
      {children}{" "}
      <Link to="/admin/roles" className="underline">
        {t("nav.adminRoles")}
      </Link>
    </p>
  );
}
