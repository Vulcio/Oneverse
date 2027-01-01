import { taskStarted } from "@oneverse/app/background-tasks";
import type { MoveDeckRequest } from "@oneverse/core";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";

/** The files slides are made from, by their names' ends. */
const IMPORTED = /\.(oneverse|zip|pdf|pptx|ppsx|potx|ppt|pps|pot|odp|otp|html?)$/i;

/** What a file picker offers of them. */
export const IMPORT_ACCEPT =
  ".oneverse,.zip,application/pdf,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,.pptx,.ppsx,.potx,application/vnd.ms-powerpoint,.ppt,.pps,.pot,application/vnd.oasis.opendocument.presentation,.odp,.otp,text/html,.html,.htm";

export const isImportable = (file: File) => IMPORTED.test(file.name);

/** How many file names a message lists. */
const NAMED = 3;

/** Says which of the files chosen can't be imported; null when they all can. */
export function useNotTaken(): (files: File[]) => string | null {
  const { t } = useTranslation();
  return (files) => {
    const others = files.filter((file) => !isImportable(file));
    if (!others.length) return null;
    const names = others.slice(0, NAMED).map((file) => file.name).join(", ");
    return t("slidesApp.drop.notTaken", { count: others.length, names: others.length > NAMED ? `${names}…` : names });
  };
}

/** What a presentation made from a file is called: the file's name, without its end. */
export const importedName = (file: File) => file.name.replace(IMPORTED, "").trim().slice(0, 200);

/**
 * A presentation made from a file: made empty, then given the file. One whose
 * file is refused doesn't stay, empty, in the list. `made` is told its id
 * before the file is sent.
 */
export async function importAsDeck(file: File, name: string, owner: MoveDeckRequest, made?: (deckId: string) => void): Promise<string> {
  const { id } = await apiClient.createDeck({ name, ...owner });
  made?.(id);
  try {
    await apiClient.importIntoDeck(id, file, file.name);
    taskStarted();
  } catch (error) {
    await apiClient.deleteDeck(id).catch(() => undefined);
    throw error;
  }
  return id;
}
