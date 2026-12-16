import { printableFile, type Attachment, type SetItemPassage, type SetlistDetail, type SetlistItem, type SetlistSongView } from "@oneverse/core";
import { apiClient } from "#/lib/api-client";
import { fileLoader, songFiles } from "#/lib/song-files";

/** One item of a set, with what exporting it needs: a song's chart as the set plays it and its printable files. */
export interface ExportItem {
  item: SetlistItem;
  /** A song's view in the set (its document, arrangement, key); null for anything else, or a song the viewer can't read. */
  view: SetlistSongView | null;
  /** A song's files that can be printed as they are (PDFs, PNG and JPEG pictures). */
  files: Attachment[];
  /** Loads one of those files' bytes (from the device when it's kept offline). */
  load: ((file: Attachment) => Promise<Blob>) | null;
  /** A passage's verses (the set's list has only its reference). */
  passage: SetItemPassage | null;
}

/**
 * Everything a set's export reads, item by item (issue #34): each song's
 * view in the set and its files' list, asked for a few at a time. A song
 * that can't be read is kept, without its chart.
 */
export async function collectSetExport(set: SetlistDetail): Promise<ExportItem[]> {
  const items = [...set.items].sort((a, b) => a.position - b.position);
  const out: ExportItem[] = [];
  for (let start = 0; start < items.length; start += 4) {
    const batch = items.slice(start, start + 4);
    out.push(...(await Promise.all(batch.map((item) => collectItem(set.id, item)))));
  }
  return out;
}

async function collectItem(setId: string, item: SetlistItem): Promise<ExportItem> {
  const kind = item.kind ?? "SONG";
  if (kind === "PASSAGE") {
    const view = await apiClient.getSetlistSong(setId, item.id).catch(() => null);
    return { item, view: null, files: [], load: null, passage: view?.passage ?? item.passage ?? null };
  }
  if (kind !== "SONG" || !item.song) return { item, view: null, files: [], load: null, passage: null };
  const [view, files] = await Promise.all([
    apiClient.getSetlistSong(setId, item.id).catch(() => null),
    songFiles(item.song.id).catch(() => ({ attachments: [] as Attachment[], offline: false })),
  ]);
  return {
    item,
    view: view?.song ? view : null,
    files: files.attachments.filter(printableFile),
    load: fileLoader(item.song.id, files.offline),
    passage: null,
  };
}
