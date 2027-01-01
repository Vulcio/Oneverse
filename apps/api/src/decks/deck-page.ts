import { webAddresses } from "../common/utils/web-apps.js";

/** A presentation's page in Oneverse Slides, whole; null on a server without it. */
export async function slidesDeckUrl(deckId: string): Promise<string | null> {
  const { slides } = await webAddresses();
  return slides && `${slides}/decks/${deckId}`;
}
