import type { ApiClient, CollectionPart, MediaCollection, SetlistDetail, SetMediaInput } from "@oneverse/core";

/** A new item of a set's own photos, video or audio, with nothing in it yet: its id. */
export async function newSetMediaItem(api: ApiClient, setId: string, media: { name: string; shown: SetMediaInput }, segmentId?: string): Promise<string> {
  const before = new Set((await api.getSetlist(setId)).items.map((item) => item.id));
  const changed = await api.addSetlistItem(setId, { media, ...(segmentId && { segmentId }) });
  return changed.items.find((item) => !before.has(item.id) && item.deck?.media)!.id;
}

/** Parts of a collection of Media (issue #910) put in a set: its photos an item, its sounds another, and one for each of its videos. All of it, or nothing: the set as it now is. */
export async function addCollectionToSet(api: ApiClient, setId: string, { id, name, shown }: Pick<MediaCollection, "id" | "name" | "shown">, parts: readonly CollectionPart[], segmentId?: string): Promise<SetlistDetail | null> {
  const videos = parts.includes("videos") ? (await api.getMediaCollection(id)).items.filter((item) => item.kind === "video" || item.kind === "youtube") : [];
  const items: { name: string; shown: SetMediaInput; mediaIds?: string[] }[] = [
    ...(parts.includes("photos") ? [{ name, shown: { kind: "photos" as const, ...shown.photos } }] : []),
    ...videos.map((video) => ({ name: video.name, shown: { kind: "video" as const }, mediaIds: [video.id] })),
    ...(parts.includes("sounds") ? [{ name, shown: { kind: "audio" as const, ...shown.audio } }] : []),
  ];
  const made: string[] = [];
  let set: SetlistDetail | null = null;
  try {
    for (const { mediaIds, ...media } of items) {
      const itemId = await newSetMediaItem(api, setId, media, segmentId);
      made.push(itemId);
      set = await api.addSetMediaFromMedia(setId, itemId, { collectionId: id, mediaIds });
    }
    return set;
  } catch (error) {
    // Nothing half done left behind.
    for (const itemId of made) await api.removeSetlistItem(setId, itemId).catch(() => undefined);
    throw error;
  }
}
