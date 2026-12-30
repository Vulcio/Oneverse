import { FEATURE_AUDIENCES, type FeatureAudience, type FeatureKey } from "@oneverse/core";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { FieldError } from "@oneverse/ui/components/field";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { apiClient } from "#/lib/api-client";
import type { TextKey } from "@oneverse/ui/lib/texts";

export const Route = createFileRoute("/_protected/admin/features")({
  loader: () => apiClient.adminGetFeatureSettings(),
  component: AdminFeaturesPage,
});

const NAMES: Record<FeatureKey, { name: TextKey; hint: TextKey }> = {
  slides: { name: "admin.featureSlides", hint: "admin.featureSlidesHint" },
  quizzes: { name: "admin.featureQuizzes", hint: "admin.featureQuizzesHint" },
  setExport: { name: "admin.featureSetExport", hint: "admin.featureSetExportHint" },
  gridView: { name: "admin.featureGridView", hint: "admin.featureGridViewHint" },
  phones: { name: "admin.featurePhones", hint: "admin.featurePhonesHint" },
  sheetMusic: { name: "admin.featureSheetMusic", hint: "admin.featureSheetMusicHint" },
  backingBand: { name: "admin.featureBackingBand", hint: "admin.featureBackingBandHint" },
};

/**
 * Admin > Features: features not ready for everyone (FEATURES in core), each
 * for admins only until it's opened to everyone. FEATURES_FOR_EVERYONE opens
 * them too; a saved choice wins.
 */
function AdminFeaturesPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const summary = Route.useLoaderData();
  const initial = () => Object.fromEntries(summary.features.map((feature) => [feature.key, feature.audience])) as Record<FeatureKey, FeatureAudience>;
  const [audiences, setAudiences] = useState(initial);
  useEffect(() => setAudiences(initial()), [summary]);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = summary.features.some((feature) => feature.source === "database");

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

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("admin.featuresTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("admin.featuresDescription")}</p>
      </div>
      <Card>
        <CardContent className="flex flex-col divide-y">
          {summary.features.map((feature) => (
            <div key={feature.key} className="flex flex-wrap items-center gap-3 py-3" data-testid={`feature-${feature.key}`}>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium">{t(NAMES[feature.key].name)}</span>
                <span className="text-xs text-muted-foreground">{t(NAMES[feature.key].hint)}</span>
                <span className="text-xs text-muted-foreground">
                  {feature.source === "database" ? t("admin.securityFromDatabase") : feature.source === "env" ? t("admin.securityFromEnv", { name: summary.env }) : t("admin.securityFromDefault", { name: summary.env })}
                </span>
              </span>
              <NativeSelect
                value={audiences[feature.key]}
                onChange={(event) => setAudiences({ ...audiences, [feature.key]: event.target.value as FeatureAudience })}
                aria-label={t(NAMES[feature.key].name)}
                data-testid={`feature-${feature.key}-audience`}
              >
                {FEATURE_AUDIENCES.map((audience) => (
                  <option key={audience} value={audience}>
                    {audience === "everyone" ? t("admin.featuresEveryone") : t("admin.featuresAdmins")}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ))}
        </CardContent>
      </Card>
      {error ? <FieldError>{error}</FieldError> : null}
      <div className="flex items-center justify-between">
        <Button onClick={() => void run(() => apiClient.adminSaveFeatureSettings(audiences), setSaving)} disabled={saving} data-testid="features-save">
          {saving ? t("admin.authSaving") : t("admin.authSaveConfig")}
        </Button>
        {saved ? (
          <ConfirmButton
            label={t("admin.authClearConfig")}
            confirmLabel={t("admin.authConfirmClear")}
            busyLabel={t("admin.authClearing")}
            cancelLabel={t("admin.cancel")}
            busy={clearing}
            onConfirm={() => run(() => apiClient.adminClearFeatureSettings(), setClearing)}
          />
        ) : null}
      </div>
    </div>
  );
}
