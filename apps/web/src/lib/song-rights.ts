import { useEffect, useState } from "react";
import { apiClient } from "#/lib/api-client";

/** Whether a song is theirs to change, asked as what needs it opens; offline, no. */
export function useCanEditSong(songVersionId: string): boolean {
  const [canEdit, setCanEdit] = useState(false);
  useEffect(() => {
    let gone = false;
    setCanEdit(false);
    apiClient.getSongVersion(songVersionId).then(
      (song) => {
        if (!gone) setCanEdit(song.canEdit);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [songVersionId]);
  return canEdit;
}
