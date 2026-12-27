import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";

/**
 * Asks whether one's own personal song going where a team uses it - its set,
 * its songbook (issue #340) - is shared with the team or moved to it.
 * Open while `song` is set. `words`: what's asked and offered, when it isn't
 * a song (issue #898: a presentation); without `canMove`, only to share it.
 */
export function TeamAccessDialog({
  testId,
  song,
  team,
  description,
  busy,
  error,
  words,
  canMove = true,
  onChoose,
  onCancel,
}: {
  testId: string;
  song: string | null;
  team: string;
  description: string;
  busy: boolean;
  error: string | null;
  words?: { title: string; share: string; shareHint: string; moveHint: string };
  canMove?: boolean;
  onChoose: (access: "share" | "move") => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={song !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent data-testid={testId}>
        <DialogHeader>
          <DialogTitle>{words?.title ?? t("sets.teamAccess.title", { song: song ?? "", team })}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Button type="button" disabled={busy} onClick={() => onChoose("share")} data-testid={`${testId}-share`}>
              {words?.share ?? t("sets.teamAccess.share", { team })}
            </Button>
            <p className="text-xs text-muted-foreground">{words?.shareHint ?? t("sets.teamAccess.shareHint")}</p>
          </div>
          {canMove ? (
          <div className="flex flex-col gap-1">
            <Button type="button" variant="outline" disabled={busy} onClick={() => onChoose("move")} data-testid={`${testId}-move`}>
              {t("sets.teamAccess.move", { team })}
            </Button>
            <p className="text-xs text-muted-foreground">{words?.moveHint ?? t("sets.teamAccess.moveHint")}</p>
          </div>
          ) : null}
          {error ? (
            <FieldError>
              {error}
            </FieldError>
          ) : null}
          <Button type="button" variant="ghost" className="self-end" onClick={onCancel}>
            {t("sets.teamAccess.cancel")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
