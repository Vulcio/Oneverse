import { useTranslation } from "react-i18next";
import { TeamAccessDialog } from "@oneverse/app/components/team-access";
import { useConsole } from "../lib/console";

/** One's own song or presentation shown in a team's set (issue #1027): shared with the team or moved to it first, as the set's own Add asks. Drawn where it was found, so it opens over the search or a phone's sheet. */
export function AccessQuestion({ search = false }: { search?: boolean }) {
  const { t } = useTranslation();
  const { copy, unplanned } = useConsole();
  const { answer } = unplanned;
  const asked = unplanned.asked?.search === search ? unplanned.asked : null;
  const team = copy.set.teamName ?? "";
  return (
    <TeamAccessDialog
      testId="operator-access"
      song={asked?.name ?? null}
      team={team}
      words={asked?.deck ? { title: t("sets.deckAccess.title", { name: asked.name }), share: t("sets.deckAccess.share"), shareHint: t("sets.deckAccess.shareHint"), moveHint: t("sets.deckAccess.moveHint") } : undefined}
      description={asked?.deck ? t("sets.deckAccess.description") : t("sets.teamAccess.description", { team })}
      busy={false}
      error={null}
      canMove={asked?.canMove ?? false}
      onChoose={answer}
      onCancel={() => answer(null)}
    />
  );
}
