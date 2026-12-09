import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { FREE_PICTURE_PROVIDERS, type FreePicture, type FreePictureProvider, type FreePictureProviders, type FreePictureResults, type FreePictureSearchQuery, type FreePictureSettings } from "@oneverse/core";
import { decryptSecret, encryptSecret } from "@oneverse/secret-crypto";
import { redis } from "../jobs/redis.js";
import { providerFetch } from "../metadata/provider-timeout.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** How many pictures a page of results holds. */
const PER_PAGE = 24;
/** Pixabay asks that answers be kept a day (its API terms); Pexels's are kept as long, to spare its hourly allowance. */
const KEPT_SECONDS = 24 * 60 * 60;
const CACHE_PREFIX = "free-pictures:";

const NAMES: Record<FreePictureProvider, string> = { pexels: "Pexels", pixabay: "Pixabay" };
const ENV_KEYS: Record<FreePictureProvider, string> = { pexels: "PEXELS_API_KEY", pixabay: "PIXABAY_API_KEY" };
const COLUMNS = { pexels: "pexelsKeyEnc", pixabay: "pixabayKeyEnc" } as const;

/** The providers' addresses: their own, or the e2e suites' stand-ins. */
const pexelsApi = () => (process.env.PEXELS_API_URL || "https://api.pexels.com").replace(/\/$/, "");
const pixabayApi = () => (process.env.PIXABAY_API_URL || "https://pixabay.com/api").replace(/\/$/, "");

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer: string;
  photographer_url?: string;
  alt?: string;
  src: Record<string, string>;
}
interface PixabayHit {
  id: number;
  pageURL: string;
  previewURL: string;
  webformatURL: string;
  largeImageURL: string;
  imageWidth: number;
  imageHeight: number;
  user: string;
  user_id: number;
  tags?: string;
}

/** A picture found, with where its big version is (only the server downloads it). */
export interface FreePictureFound extends FreePicture {
  imageUrl: string;
}

/**
 * Free pictures for slides (issue #648): Pexels and Pixabay searched with
 * the admin's keys (else PEXELS_API_KEY, PIXABAY_API_KEY), resolved fresh on
 * every call; a provider without a key isn't asked. Results are kept a day.
 * A picture put on a slide is downloaded by the server and kept with the
 * deck (Pixabay doesn't allow showing its addresses for good), with who
 * took it.
 */
@Injectable()
export class FreePicturesService {
  private readonly logger = new Logger(FreePicturesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async settings(): Promise<FreePictureSettings> {
    const row = await this.row();
    const one = (provider: FreePictureProvider) => ({
      source: row?.[COLUMNS[provider]] ? ("database" as const) : process.env[ENV_KEYS[provider]] ? ("env" as const) : ("none" as const),
      hasDatabaseKey: !!row?.[COLUMNS[provider]],
    });
    return { pexels: one("pexels"), pixabay: one("pixabay") };
  }

  /** Saves the keys given, the rest kept; "" clears one (back to the environment's). Answers kept from the old key go. */
  async saveKeys(change: { pexelsKey?: string; pixabayKey?: string }): Promise<FreePictureSettings> {
    const data: { pexelsKeyEnc?: string | null; pixabayKeyEnc?: string | null } = {};
    for (const provider of FREE_PICTURE_PROVIDERS) {
      const key = provider === "pexels" ? change.pexelsKey : change.pixabayKey;
      if (key === undefined) continue;
      if (key && !/^[\w-]{8,200}$/.test(key)) throw new BadRequestException(`A ${NAMES[provider]} API key is letters, digits, - and _`);
      data[COLUMNS[provider]] = key ? encryptSecret(key, process.env.SETTINGS_ENCRYPTION_KEY) : null;
    }
    await this.prisma.client.freePictureSettings.upsert({ where: { id: "singleton" }, create: { id: "singleton", ...data }, update: data });
    await this.forget();
    return this.settings();
  }

  /** Whether each provider answers with its key: a search for something common. */
  async test(provider: FreePictureProvider): Promise<{ ok: boolean; message: string }> {
    if (!(await this.key(provider))) return { ok: false, message: `No ${NAMES[provider]} API key is set: ${NAMES[provider]} isn't searched.` };
    try {
      const found = await this.ask(provider, { q: "mountains", provider, page: 1 });
      return { ok: true, message: `${NAMES[provider]} answered (${found.pictures.length} pictures of mountains).` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Which providers can be searched, for the editor to offer them or not. */
  async available(): Promise<FreePictureProviders> {
    const [pexels, pixabay] = await Promise.all([this.key("pexels"), this.key("pixabay")]);
    return { pexels: !!pexels, pixabay: !!pixabay };
  }

  /** A page of pictures for what's asked, kept a day. */
  async search(query: FreePictureSearchQuery): Promise<FreePictureResults> {
    const page = Number(query.page ?? 1);
    const cacheKey = `${CACHE_PREFIX}${query.provider}:${query.orientation ?? "any"}:${page}:${query.q.toLowerCase()}`;
    const kept = await redis()
      .get(cacheKey)
      .catch(() => null);
    if (kept) {
      try {
        return JSON.parse(kept) as FreePictureResults;
      } catch {
        // Asked again below.
      }
    }
    const found = await this.ask(query.provider, { ...query, page });
    const results: FreePictureResults = { pictures: found.pictures.map(({ imageUrl: _imageUrl, ...picture }) => picture), more: found.more };
    await redis()
      .set(cacheKey, JSON.stringify(results), "EX", KEPT_SECONDS)
      .catch(() => undefined);
    return results;
  }

  /** One picture by its number at the provider, asked again (never an address a client sent). */
  async find(provider: FreePictureProvider, id: string): Promise<FreePictureFound> {
    const key = await this.requireKey(provider);
    if (provider === "pexels") {
      const res = await this.call(provider, `${pexelsApi()}/v1/photos/${encodeURIComponent(id)}`, { headers: { Authorization: key } });
      if (res.status === 404) throw new NotFoundException("Pexels has no picture with this number");
      await this.refused(provider, res);
      return fromPexels((await res.json()) as PexelsPhoto);
    }
    const res = await this.call(provider, `${pixabayApi()}/?${new URLSearchParams({ key, id })}`);
    if (res.status === 400 || res.status === 404) throw new NotFoundException("Pixabay has no picture with this number");
    await this.refused(provider, res);
    const hit = ((await res.json()) as { hits?: PixabayHit[] }).hits?.[0];
    if (!hit) throw new NotFoundException("Pixabay has no picture with this number");
    return fromPixabay(hit);
  }

  /** The credit shown with a picture on a slide: who took it, and where it's from. */
  credit(picture: Pick<FreePicture, "author" | "provider">): string {
    return `${picture.author} / ${NAMES[picture.provider]}`.slice(0, 200);
  }

  private async ask(provider: FreePictureProvider, query: FreePictureSearchQuery & { page: number }): Promise<{ pictures: FreePictureFound[]; more: boolean }> {
    const key = await this.requireKey(provider);
    if (provider === "pexels") {
      const params = new URLSearchParams({ query: query.q, per_page: String(PER_PAGE), page: String(query.page) });
      if (query.orientation) params.set("orientation", query.orientation);
      const res = await this.call(provider, `${pexelsApi()}/v1/search?${params}`, { headers: { Authorization: key } });
      await this.refused(provider, res);
      const body = (await res.json()) as { photos?: PexelsPhoto[]; next_page?: string };
      return { pictures: (body.photos ?? []).map(fromPexels), more: !!body.next_page };
    }
    const params = new URLSearchParams({ key, q: query.q, image_type: "photo", safesearch: "true", per_page: String(PER_PAGE), page: String(query.page) });
    if (query.orientation === "landscape") params.set("orientation", "horizontal");
    if (query.orientation === "portrait") params.set("orientation", "vertical");
    const res = await this.call(provider, `${pixabayApi()}/?${params}`);
    // Past the last page, Pixabay answers 400 "out of valid range".
    if (res.status === 400 && query.page > 1) return { pictures: [], more: false };
    await this.refused(provider, res);
    const body = (await res.json()) as { totalHits?: number; hits?: PixabayHit[] };
    const hits = body.hits ?? [];
    return { pictures: hits.map(fromPixabay), more: query.page * PER_PAGE < (body.totalHits ?? 0) };
  }

  private async call(provider: FreePictureProvider, url: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await providerFetch(url, init);
    } catch (err) {
      this.logger.warn(`${NAMES[provider]} couldn't be reached: ${err instanceof Error ? err.message : String(err)}`);
      throw new BadGatewayException(`${NAMES[provider]} couldn't be reached`);
    }
  }

  /** A refusal worded for people: a wrong key, the allowance spent, or the provider failing. */
  private async refused(provider: FreePictureProvider, res: Response): Promise<void> {
    if (res.ok) return;
    // Pixabay says a wrong key with a 400 and words.
    const said = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(said))) throw new ServiceUnavailableException(`${NAMES[provider]} refused this server's API key`);
    if (res.status === 429) throw new ServiceUnavailableException(`${NAMES[provider]}'s limit for this server is reached: try again later`);
    throw new BadGatewayException(`${NAMES[provider]} answered ${res.status}`);
  }

  private async requireKey(provider: FreePictureProvider): Promise<string> {
    const key = await this.key(provider);
    if (!key) throw new ServiceUnavailableException(`${NAMES[provider]} isn't set up on this server`);
    return key;
  }

  /** The database's key, else the environment's, else none. */
  private async key(provider: FreePictureProvider): Promise<string | null> {
    const saved = (await this.row())?.[COLUMNS[provider]];
    if (saved) {
      try {
        return decryptSecret(saved, process.env.SETTINGS_ENCRYPTION_KEY);
      } catch (err) {
        this.logger.warn(`The saved ${NAMES[provider]} API key can't be decrypted (was SETTINGS_ENCRYPTION_KEY changed?): ${err instanceof Error ? err.message : String(err)}`);
        return null;
      }
    }
    return process.env[ENV_KEYS[provider]] || null;
  }

  private row() {
    return this.prisma.client.freePictureSettings.findUnique({ where: { id: "singleton" }, select: { pexelsKeyEnc: true, pixabayKeyEnc: true } });
  }

  /** Every kept answer removed: another key may see other pictures. */
  private async forget(): Promise<void> {
    try {
      let cursor = "0";
      do {
        const [next, keys] = await redis().scan(cursor, "MATCH", `${CACHE_PREFIX}*`, "COUNT", 500);
        cursor = next;
        if (keys.length) await redis().del(...keys);
      } while (cursor !== "0");
    } catch (err) {
      this.logger.warn(`Kept free picture searches couldn't be removed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function fromPexels(photo: PexelsPhoto): FreePictureFound {
  return {
    provider: "pexels",
    id: String(photo.id),
    width: photo.width,
    height: photo.height,
    thumbUrl: photo.src.medium ?? photo.src.small ?? photo.src.tiny ?? "",
    alt: photo.alt ?? "",
    author: photo.photographer || "Pexels",
    authorUrl: photo.photographer_url || null,
    pageUrl: photo.url,
    // About 1880 wide: sharp on a 1080p screen, under a megabyte.
    imageUrl: photo.src.large2x ?? photo.src.large ?? photo.src.original ?? "",
  };
}

function fromPixabay(hit: PixabayHit): FreePictureFound {
  return {
    provider: "pixabay",
    id: String(hit.id),
    width: hit.imageWidth,
    height: hit.imageHeight,
    thumbUrl: hit.webformatURL || hit.previewURL,
    alt: hit.tags ?? "",
    author: hit.user || "Pixabay",
    authorUrl: hit.user ? `https://pixabay.com/users/${encodeURIComponent(hit.user)}-${hit.user_id}/` : null,
    pageUrl: hit.pageURL,
    imageUrl: hit.largeImageURL || hit.webformatURL,
  };
}
