import { deckYouTubeLink, deckYouTubePicture } from "@oneverse/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Input } from "@oneverse/ui/components/input";

/** A YouTube video chosen for a slide: its ID and where it starts. */
export interface YouTubeChosen {
  video: string;
  start?: number;
}

/**
 * A YouTube video put on a slide (issue #688): its address pasted, its
 * picture shown to check it's the right one. It plays in YouTube's own
 * player on screens that are online, which the dialog says.
 */
export function YouTubeDialog({ open, onOpenChange, onChoose }: { open: boolean; onOpenChange: (open: boolean) => void; onChoose: (chosen: YouTubeChosen) => void }) {
  const { t } = useTranslation();
  const [link, setLink] = useState("");
  const read = link.trim() ? deckYouTubeLink(link) : null;
  const choose = () => {
    if (!read) return;
    onChoose(read);
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="youtube-dialog">
        <DialogHeader>
          <DialogTitle>{t("slidesApp.youtube.title")}</DialogTitle>
          <DialogDescription>{t("slidesApp.youtube.description")}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            choose();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("slidesApp.youtube.link")}
            <Input autoFocus value={link} placeholder="https://www.youtube.com/watch?v=…" onChange={(event) => setLink(event.target.value)} data-testid="youtube-link" />
          </label>
          {link.trim() && !read ? (
            <p className="text-sm text-destructive" data-testid="youtube-not-a-link">
              {t("slidesApp.youtube.notALink")}
            </p>
          ) : null}
          {read ? <img src={deckYouTubePicture(read.video)} alt="" className="aspect-video w-full rounded-md bg-muted object-cover" data-testid="youtube-picture" /> : null}
          <DialogFooter>
            <Button type="submit" disabled={!read} data-testid="youtube-put">
              {t("slidesApp.insert")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
