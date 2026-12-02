import type { ApiClient, UserProfile } from "@oneverse/core";
import { Music } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { FieldError } from "@oneverse/ui/components/field";

/**
 * A Songverse of one's own (issue #622), on Settings > Account in every app:
 * how one has Songverse - a team that uses it, as a server admin - and one's
 * own turned on or off. Not shown on a server without organisations, where
 * everyone has it.
 */
export function MySongverseCard({ api, profile, onChanged }: { api: ApiClient; profile: UserProfile; onChanged?: () => void }) {
  const { t } = useTranslation();
  const [personal, setPersonal] = useState(profile.songverse?.personal ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const access = profile.songverse;
  if (!access || access.from === "everyone") return null;

  const turn = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const changed = await api.updateMe({ personalSongverse: on });
      setPersonal(changed.songverse?.personal ?? on);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  const status = personal ? t("mySongverse.on") : access.from === "team" ? t("mySongverse.fromTeam") : access.from === "admin" ? t("mySongverse.fromAdmin") : t("mySongverse.off");
  return (
    <Card data-testid="my-songverse" data-on={personal}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Music className="size-4" aria-hidden />
          {t("mySongverse.title")}
        </CardTitle>
        <CardDescription>{t("mySongverse.hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        <p className="text-sm" data-testid="my-songverse-status">
          {status}
        </p>
        {personal ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void turn(false)} data-testid="my-songverse-off">
            {t("mySongverse.turnOff")}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => void turn(true)} data-testid="my-songverse-on">
            {t("mySongverse.turnOn")}
          </Button>
        )}
        {personal ? <p className="text-xs text-muted-foreground">{t("mySongverse.offHint")}</p> : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
    </Card>
  );
}

/**
 * Songverse when it isn't theirs (issue #622): what it is, and a button to
 * turn on their own; the Oneverse app and Plan are theirs either way.
 */
export function TurnOnSongverse({ api, oneverse, plan, onTurnedOn }: { api: ApiClient; oneverse: string; plan: string | null; onTurnedOn: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnOn = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.updateMe({ personalSongverse: true });
      onTurnedOn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md" data-testid="turn-on-songverse">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Music className="size-5" aria-hidden />
            {t("mySongverse.pageTitle")}
          </CardTitle>
          <CardDescription>{t("mySongverse.pageHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Button disabled={busy} onClick={() => void turnOn()} data-testid="turn-on-songverse-button">
            {t("mySongverse.turnOn")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("mySongverse.pageTeams")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" render={<a href={oneverse} />}>
              {t("mySongverse.openOneverse")}
            </Button>
            {plan ? (
              <Button variant="outline" size="sm" render={<a href={plan} />}>
                {t("mySongverse.openPlan")}
              </Button>
            ) : null}
          </div>
          {error ? <FieldError>{error}</FieldError> : null}
        </CardContent>
      </Card>
    </div>
  );
}
