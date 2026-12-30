import type { OrganizationSummary } from "@oneverse/core";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { useRouteContext } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";

export type SongbookOwner = "personal" | "global" | `team:${string}` | `organization:${string}`;

/** The owner as the API takes it, for a new songbook (from a catalogue or not). */
export function songbookOwnerFields(owner: SongbookOwner): { teamId?: string; global: boolean; organizationId?: string } {
  return {
    teamId: owner.startsWith("team:") ? owner.slice(5) : undefined,
    global: owner === "global",
    organizationId: owner.startsWith("organization:") ? owner.slice(13) : undefined,
  };
}

/** Who a new songbook belongs to: themselves, a team, an organisation they're an admin of (issue #620), or everyone (global admins). */
export function SongbookOwnerSelect({ value, onChange }: { value: SongbookOwner; onChange: (owner: SongbookOwner) => void }) {
  const { t } = useTranslation();
  const { session, teams } = useRouteContext({ from: "/_protected" });
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  useEffect(() => {
    let live = true;
    apiClient
      .listMyOrganizations()
      .then((mine) => live && setOrganizations(mine.organizations.filter((organization) => organization.currentUserRole === "ADMIN")))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="flex flex-col gap-2">
      <NativeSelect
        id="songbook-ownership"
        aria-label={t("songbooks.ownership")}
        value={value}
        onChange={(e) => onChange(e.target.value as SongbookOwner)}
        className="w-full"
      >
        <option value="personal">{t("songbooks.personal")}</option>
        {teams.map((team) => (
          <option key={team.id} value={`team:${team.id}`}>
            {team.name}
          </option>
        ))}
        {organizations.map((organization) => (
          <option key={organization.id} value={`organization:${organization.id}`}>
            {t("songbooks.organizationOwner", { name: organization.name })}
          </option>
        ))}
        {session.isGlobalAdmin ? <option value="global">{t("songbooks.global")}</option> : null}
      </NativeSelect>
      {value.startsWith("organization:") ? <p className="text-xs text-muted-foreground">{t("songbooks.organizationOwnerHint")}</p> : null}
    </div>
  );
}
