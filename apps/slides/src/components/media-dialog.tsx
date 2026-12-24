import type { MediaItem } from "@oneverse/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MediaPicker } from "@oneverse/planning/components/media-picker";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { apiClient } from "#/lib/api-client";

/** Something taken from Media (issue #910) for a slide or a question; `canFill`: offered to fill the slide, behind everything. */
export function MediaDialog({ kind, files, teamId, organizationId, canFill, onPick, onClose }: { /** Left out, any. */ kind?: "picture" | "video"; /** Only files: no YouTube videos. */ files?: boolean; teamId?: string | null; organizationId?: string | null; canFill?: boolean; onPick: (item: MediaItem, fill: boolean) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [fill, setFill] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl" data-testid="media-dialog">
        <DialogHeader>
          <DialogTitle>{t("media.picker.title")}</DialogTitle>
        </DialogHeader>
        {canFill ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={fill} onChange={(event) => setFill(event.target.checked)} data-testid="media-fill" />
            {t("slidesApp.freePicturesFill")}
          </label>
        ) : null}
        <MediaPicker
          api={apiClient}
          kind={kind}
          files={files}
          teamId={teamId}
          organizationId={organizationId}
          onPick={([item]) => {
            onClose();
            if (item) onPick(item, fill);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
