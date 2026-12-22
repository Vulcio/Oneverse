import type { ClashChoice } from "@oneverse/core";
import { CloudOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";

/** Beside the name, while the last changes couldn't be saved. */
export function NotSaved() {
  const { t } = useTranslation();
  return (
    <span className="flex items-center gap-1 font-medium text-destructive" role="status" title={t("slidesApp.saves.failedHint")}>
      <CloudOff className="size-3.5" />
      {t("slidesApp.saves.failed")}
    </span>
  );
}

/** What both changed: the slides' or questions' names, and whether the deck's design or the quiz's settings too. */
export interface ClashShown {
  names: string[];
  whole: boolean;
}

/**
 * An editor's questions about saving (issue #776): which version to keep of
 * what someone else changed too, and whether to leave with changes that
 * couldn't be saved.
 */
export function SaveDialogs({ of, clash, onResolve, leaving, onStay, onLeave }: { of: "deck" | "quiz"; clash: ClashShown | null; onResolve: (choice: ClashChoice) => void; leaving: boolean; onStay: () => void; onLeave: () => void }) {
  const { t } = useTranslation();
  const parts = !!clash?.names.length;
  return (
    <>
      {clash && !leaving ? (
        // Answered with one of its buttons: nothing is saved until then.
        <Dialog open>
          <DialogContent closable={false} data-testid="save-clash">
            <DialogHeader>
              <DialogTitle>{t(!parts ? "slidesApp.saves.clash.wholeTitle" : of === "deck" ? "slidesApp.saves.clash.deckTitle" : "slidesApp.saves.clash.quizTitle")}</DialogTitle>
              {parts ? <DialogDescription>{t(of === "deck" ? "slidesApp.saves.clash.slides" : "slidesApp.saves.clash.questions", { names: clash.names.join(", ") })}</DialogDescription> : null}
              {clash.whole ? <DialogDescription>{t(of === "deck" ? "slidesApp.saves.clash.wholeDeck" : "slidesApp.saves.clash.wholeQuiz")}</DialogDescription> : null}
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => onResolve("theirs")} data-testid="clash-theirs">
                {t("slidesApp.saves.clash.theirs")}
              </Button>
              <Button variant="outline" onClick={() => onResolve("mine")} data-testid="clash-mine">
                {t("slidesApp.saves.clash.mine")}
              </Button>
              {parts ? (
                <Button onClick={() => onResolve("both")} data-testid="clash-both">
                  {t("slidesApp.saves.clash.both")}
                </Button>
              ) : null}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
      <Dialog open={leaving} onOpenChange={(open) => !open && onStay()}>
        <DialogContent data-testid="save-leave">
          <DialogHeader>
            <DialogTitle>{t("slidesApp.saves.leave.title")}</DialogTitle>
            <DialogDescription>{t("slidesApp.saves.leave.description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={onStay} data-testid="leave-stay">
              {t("slidesApp.saves.leave.stay")}
            </Button>
            <Button variant="destructive" onClick={onLeave} data-testid="leave-anyway">
              {t("slidesApp.saves.leave.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
