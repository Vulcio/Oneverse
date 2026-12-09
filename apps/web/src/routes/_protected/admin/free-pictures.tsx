import { createFileRoute } from "@tanstack/react-router";
import { type FreePictureProvider, type FreePictureSettings } from "@oneverse/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { apiClient } from "#/lib/api-client";
import { Actions, Field, Said, useAction } from "./-metadata-providers";
import { ProviderSetupGuide } from "./-setup-guide";

export const Route = createFileRoute("/_protected/admin/free-pictures")({
  loader: () => apiClient.getFreePictureSettings(),
  component: AdminFreePicturesPage,
});

/** Admin > Free pictures (issue #648): the Pexels and Pixabay keys Oneverse Slides searches with. */
function AdminFreePicturesPage() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<FreePictureSettings>(Route.useLoaderData());
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("freePictures.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("freePictures.description")}</p>
      </div>
      <ProviderCard provider="pexels" settings={settings} onSaved={setSettings} />
      <ProviderCard provider="pixabay" settings={settings} onSaved={setSettings} />
    </div>
  );
}

function ProviderCard({ provider, settings, onSaved }: { provider: FreePictureProvider; settings: FreePictureSettings; onSaved: (next: FreePictureSettings) => void }) {
  const { t } = useTranslation();
  const [key, setKey] = useState("");
  const { busy, message, run } = useAction();
  const own = settings[provider];
  const field = provider === "pexels" ? "pexelsKey" : "pixabayKey";
  return (
    <Card data-testid={`free-pictures-${provider}`}>
      <CardHeader>
        <CardTitle className="text-sm">{t(`freePictures.${provider}Title`)}</CardTitle>
        <CardDescription>{t(`freePictures.${provider}Description`)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground" data-testid={`free-pictures-${provider}-source`}>
          {t(`freePictures.source_${own.source}`, { variable: provider === "pexels" ? "PEXELS_API_KEY" : "PIXABAY_API_KEY", name: t(`freePictures.${provider}Title`) })}
        </p>
        <ProviderSetupGuide guide={provider} defaultOpen={own.source === "none"} />
        <Field id={`free-pictures-${provider}-key`} label={t("freePictures.apiKey")} hint={t("metadataProviders.apiKeyHint")}>
          <Input
            id={`free-pictures-${provider}-key`}
            type="password"
            value={key}
            autoComplete="off"
            placeholder={own.hasDatabaseKey ? t("metadataProviders.privateKeyKeep") : ""}
            onChange={(event) => setKey(event.target.value.trim())}
          />
        </Field>
        <Actions
          busy={busy}
          onSave={() =>
            void run(async () => {
              if (key) onSaved(await apiClient.saveFreePictureKeys({ [field]: key }));
              setKey("");
              return t("metadataProviders.saved");
            })
          }
          onTest={
            own.source === "none"
              ? undefined
              : () =>
                  void run(async () => {
                    const result = await apiClient.testFreePictureKey(provider);
                    if (!result.ok) throw new Error(result.message);
                    return result.message;
                  })
          }
          onRevert={
            own.hasDatabaseKey
              ? () =>
                  run(async () => {
                    onSaved(await apiClient.saveFreePictureKeys({ [field]: "" }));
                    return t("metadataProviders.saved");
                  })
              : undefined
          }
        />
        <Said message={message} />
      </CardContent>
    </Card>
  );
}
