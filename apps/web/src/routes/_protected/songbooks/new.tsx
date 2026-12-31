import type { LanguageCode, SongbookKind } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";
import { Button } from "@oneverse/ui/components/button";
import { SongbookOwnerSelect, songbookOwnerFields, type SongbookOwner } from "#/components/songbook-owner";
import { LanguageSelect } from "#/components/language-select";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { FieldError } from "@oneverse/ui/components/field";

export const Route = createFileRoute("/_protected/songbooks/new")({
  // Without them, a songbook can still be made from nothing.
  loader: () => apiClient.listSongbookCatalogs().catch(() => []),
  component: NewSongbook,
});

function NewSongbook() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const catalogs = Route.useLoaderData();

  const [name, setName] = useState("");
  const [kind, setKind] = useState<SongbookKind>("SIMPLE");
  const [abbreviation, setAbbreviation] = useState("");
  const [language, setLanguage] = useState("");
  const [publisher, setPublisher] = useState("");
  const [year, setYear] = useState("");
  const [owner, setOwner] = useState<SongbookOwner>("personal");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A published songbook to start from (issue #1071): its details, numbers and volumes come from its catalogue.
  const [catalogId, setCatalogId] = useState("");
  const catalog = catalogs.find((one) => one.id === catalogId);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const songbook = catalog
        ? await apiClient.importSongbookFromCatalog({ catalogId: catalog.id, ...songbookOwnerFields(owner) })
        : await apiClient.createSongbook({
            name,
            kind,
            abbreviation: abbreviation.trim() || undefined,
            language: (language.trim() || undefined) as LanguageCode | undefined,
            publisher: publisher.trim() || undefined,
            year: year.trim() ? Number(year) : undefined,
            ...songbookOwnerFields(owner),
          });
      await navigate({ to: "/songbooks/$songbookId", params: { songbookId: songbook.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <h1 className="text-2xl font-semibold">{t("songbooks.createSongbook")}</h1>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("songbooks.details")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {catalogs.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="songbook-catalog">{t("songbooks.fromCatalog")}</Label>
              <NativeSelect id="songbook-catalog" value={catalogId} onChange={(e) => setCatalogId(e.target.value)} className="w-full">
                <option value="">{t("songbooks.noCatalog")}</option>
                {catalogs.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.abbreviation ? `${one.name} (${one.abbreviation})` : one.name}
                  </option>
                ))}
              </NativeSelect>
              <p className="text-xs text-muted-foreground">{catalog ? t("songbooks.fromCatalogHint") : t("songbooks.noCatalogHint")}</p>
              {catalog ? (
                <Link to="/songbook-catalogs/$catalogId" params={{ catalogId: catalog.id }} className="self-start text-sm text-primary underline underline-offset-4">
                  {t("songbooks.seeCatalog")}
                </Link>
              ) : null}
            </div>
          ) : null}
          {catalog ? null : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-name">{t("songbooks.name")}</Label>
                <Input id="songbook-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Louange et Réveil" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-kind">{t("songbooks.kind")}</Label>
                <NativeSelect
                  id="songbook-kind"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as SongbookKind)}
                  className="w-full"
                >
                  <option value="SIMPLE">{t("songbooks.kindSimple")}</option>
                  <option value="NUMBERED">{t("songbooks.kindNumbered")}</option>
                </NativeSelect>
                <p className="text-xs text-muted-foreground">
                  {kind === "SIMPLE" ? t("songbooks.kindSimpleDescription") : t("songbooks.kindNumberedDescription")}
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-abbreviation">{t("songbooks.abbreviation")}</Label>
                <Input
                  id="songbook-abbreviation"
                  value={abbreviation}
                  onChange={(e) => setAbbreviation(e.target.value)}
                  placeholder="L&R"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-language">{t("songbooks.language")}</Label>
                <LanguageSelect
                  id="songbook-language"
                  value={language}
                  onChange={setLanguage}
                  allowEmpty
                  emptyLabel={t("common.noLanguage")}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-publisher">{t("songbooks.publisher")}</Label>
                <Input id="songbook-publisher" value={publisher} onChange={(e) => setPublisher(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="songbook-year">{t("songbooks.year")}</Label>
                <Input id="songbook-year" type="number" value={year} onChange={(e) => setYear(e.target.value)} />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("songbooks.ownership")}</CardTitle>
        </CardHeader>
        <CardContent>
          <SongbookOwnerSelect value={owner} onChange={setOwner} />
        </CardContent>
      </Card>

      {error ? <FieldError>{error}</FieldError> : null}

      <Button onClick={() => void submit()} disabled={submitting || (!catalog && !name.trim())}>
        {submitting ? t("songbooks.creating") : t("songbooks.createSongbook")}
      </Button>
    </div>
  );
}
