import type { OrganizationMember } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { usePlanning } from "../host";

/** A new group's first admin (issue #619): someone in the organisation, an invitation by email, or none. */
export interface GroupAdminChoice {
  /** A member's user id, "email", or "" for none. */
  admin: string;
  email: string;
}

export const NO_GROUP_ADMIN: GroupAdminChoice = { admin: "", email: "" };

/** Whether the choice can be sent: an email typed when inviting by email. */
export const groupAdminReady = (choice: GroupAdminChoice) => choice.admin !== "email" || choice.email.includes("@");

/** What goes with the new group: its admin's id, if one was picked. */
export const groupAdminField = (choice: GroupAdminChoice) => (choice.admin && choice.admin !== "email" ? { adminUserId: choice.admin } : {});

/** Once the group is made: the invitation, when its admin is invited by email. */
export async function inviteGroupAdmin(api: ReturnType<typeof usePlanning>["api"], teamId: string, choice: GroupAdminChoice) {
  if (choice.admin === "email" && choice.email.trim()) await api.inviteToTeam(teamId, { email: choice.email.trim(), role: "ADMIN" });
}

/**
 * Who leads a group an organisation's admin makes (issue #619): they aren't
 * put in it themselves, so they may name its admin - or none, and the
 * organisation's admins run it.
 */
export function GroupAdminField({ organizationId, value, onChange }: { organizationId: string; value: GroupAdminChoice; onChange: (value: GroupAdminChoice) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [members, setMembers] = useState<OrganizationMember[]>([]);

  useEffect(() => {
    let live = true;
    api
      .listOrganizationMembers(organizationId)
      .then((list) => live && setMembers(list))
      .catch(() => live && setMembers([]));
    return () => {
      live = false;
    };
  }, [api, organizationId]);

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`group-admin-${organizationId}`}>{t("organizations.groupAdmin")}</Label>
      <NativeSelect id={`group-admin-${organizationId}`} value={value.admin} onChange={(e) => onChange({ ...value, admin: e.target.value })} data-testid="group-admin">
        <option value="">{t("organizations.groupAdminNone")}</option>
        {members.map((member) => (
          <option key={member.userId} value={member.userId}>
            {member.displayName}
          </option>
        ))}
        <option value="email">{t("organizations.groupAdminByEmail")}</option>
      </NativeSelect>
      {value.admin === "email" ? (
        <Input type="email" value={value.email} maxLength={320} placeholder={t("organizations.groupAdminEmail")} aria-label={t("organizations.groupAdminEmail")} onChange={(e) => onChange({ ...value, email: e.target.value })} data-testid="group-admin-email" />
      ) : null}
      <span className="text-xs text-muted-foreground">{t("organizations.groupAdminHint")}</span>
    </div>
  );
}
