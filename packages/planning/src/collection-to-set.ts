import type { ApiClient, MediaCollection, SetlistDetail, SetMediaInput } from "@oneverse/core";

/** A new item of a set's own photos, video or audio, with nothing in it yet: its id. */
export async function newSetMediaItem(api: ApiClient, setId: string, media: { name: string; shown: SetMediaInput }, segmentId?: string): Promise<string> {
  const before = new Set((await api.getSetlist(setId)).items.map((item) => item.id));
  const changed = await api.addSetlistItem(setId, { media, ...(segmentId && { segmentId }) });
  return changed.items.find((item) => !before.has(item.id) && item.deck?.media)!.id;
}

/** A collection of Media (issue #910) put in a set, as an item of its own: the set as it now is. */
export async function addCollectionToSet(api: ApiClient, setId: string, { id, name, shown }: Pick<MediaCollection, "id" | "name" | "shown">, segmentId?: string): Promise<SetlistDetail> {
  const itemId = await newSetMediaItem(api, setId, { name, shown }, segmentId);
  try {
    return await api.addSetMediaFromMedia(setId, itemId, { collectionId: id });
  } catch (error) {
    // No empty item left behind.
    await api.removeSetlistItem(setId, itemId).catch(() => undefined);
    throw error;
  }
}
