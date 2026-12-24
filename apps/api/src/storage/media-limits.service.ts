import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { BadRequestException, Injectable, PayloadTooLargeException } from "@nestjs/common";
import { MEDIA_DEFAULT_SIDE, MEDIA_MOST_MB, type MediaLimits } from "@oneverse/core";
import type { Metadata, Sharp } from "sharp";
import { readUpload, type UploadedDiskFile } from "../common/uploads.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { jpegWithoutPlace, saysWhere } from "./photo-location.js";

const BYTES_PER_MB = 1024 * 1024;
const SINGLETON_ID = "singleton";
const FIELDS = { mediaMaxSide: true, mediaMaxPictureMb: true, mediaMaxVideoMb: true } as const;
type Row = { mediaMaxSide: number | null; mediaMaxPictureMb: number | null; mediaMaxVideoMb: number | null };
const UNSET: Row = { mediaMaxSide: null, mediaMaxPictureMb: null, mediaMaxVideoMb: null };

/** Whose a file is going to be: what its limits come from. */
interface FileOwner {
  ownerTeamId: string | null;
  ownerOrganizationId?: string | null;
}

/** The formats made again as they were; quality where it's said, first as good as can be told apart, then for a file still too heavy. */
const QUALITY = { jpeg: [90, 78], webp: [88, 75], avif: [70, 55] } as const;

/**
 * What images and videos are kept as (issue #910): the organisation's
 * choice for its own and its teams' - in Media, a set or a presentation -
 * else the server's (Admin > Storage), else the built-in one. A picture
 * that's bigger is made smaller as it comes in; a video is refused. What's
 * already kept isn't touched.
 */
@Injectable()
export class MediaLimitsService {
  constructor(private readonly prisma: PrismaService) {}

  /** What an admin set for the server; null where the built-in one stands. */
  async serverRow(): Promise<Row> {
    return (await this.prisma.client.storageSettings.findUnique({ where: { id: SINGLETON_ID }, select: FIELDS })) ?? UNSET;
  }

  /** Null goes back to the built-in one; left out keeps it. */
  async saveServer(data: Partial<Row>): Promise<void> {
    await this.prisma.client.storageSettings.upsert({ where: { id: SINGLETON_ID }, create: { id: SINGLETON_ID, ...data }, update: data });
  }

  async of({ ownerTeamId, ownerOrganizationId }: FileOwner): Promise<MediaLimits> {
    const [server, organization] = await Promise.all([
      this.serverRow(),
      ownerOrganizationId
        ? this.prisma.client.organization.findUnique({ where: { id: ownerOrganizationId }, select: FIELDS })
        : ownerTeamId
          ? this.prisma.client.team.findUnique({ where: { id: ownerTeamId }, select: { organization: { select: FIELDS } } }).then((team) => team?.organization ?? null)
          : null,
    ]);
    const said = <K extends keyof Row>(key: K, builtIn: number) => organization?.[key] ?? server[key] ?? builtIn;
    return { maxSide: said("mediaMaxSide", MEDIA_DEFAULT_SIDE), maxPictureMb: said("mediaMaxPictureMb", MEDIA_MOST_MB.picture), maxVideoMb: said("mediaMaxVideoMb", MEDIA_MOST_MB.video) };
  }

  /**
   * An upload as it's kept, before it's stored: a picture no bigger than its
   * owner allows, without where it was taken, and its size as it's seen; a
   * video as it is, refused when it's too heavy. An animation keeps its size.
   */
  async fit(owner: FileOwner, kind: "picture" | "video" | "sound", file: UploadedDiskFile): Promise<{ file: UploadedDiskFile; width: number | null; height: number | null }> {
    const as = { file, width: null, height: null };
    if (kind === "sound") return as;
    const limits = await this.of(owner);
    if (kind === "video") {
      if (file.size > limits.maxVideoMb * BYTES_PER_MB) throw tooHeavy("video", limits.maxVideoMb);
      return as;
    }
    const picture = await fitPicture(await readUpload(file), limits);
    if (!picture.bytes) return { file, width: picture.width, height: picture.height };
    // In the place of the one that came: removed with it once the request is answered.
    await writeFile(file.path, picture.bytes);
    return { file: { ...file, size: picture.bytes.length, sha256: createHash("sha256").update(picture.bytes).digest("hex") }, width: picture.width, height: picture.height };
  }
}

const tooHeavy = (what: "photo" | "video", mb: number) => new PayloadTooLargeException({ code: "MEDIA_TOO_LARGE", message: `A ${what} can be up to ${mb} MB here`, limitBytes: mb * BYTES_PER_MB });

/** A picture within `limits`; `bytes` null when it already is, and says nothing of where it was taken. */
export async function fitPicture(bytes: Buffer, limits: Pick<MediaLimits, "maxSide" | "maxPictureMb">): Promise<{ bytes: Buffer | null; width: number | null; height: number | null }> {
  const { default: sharp } = await import("sharp");
  let meta: Metadata;
  try {
    meta = await sharp(bytes).metadata();
  } catch {
    throw new BadRequestException("This picture can't be read");
  }
  // As it's seen: a phone says how its photo is turned rather than turning it.
  const { width, height } = meta.autoOrient;
  const size = { width: width || null, height: height || null };
  const most = limits.maxPictureMb * BYTES_PER_MB;
  const moves = (meta.pages ?? 1) > 1;
  const bigger = !moves && limits.maxSide > 0 && Math.max(width, height) > limits.maxSide;
  const format = meta.format === "heif" ? "avif" : meta.format;
  const quality = format === "jpeg" || format === "webp" || format === "avif" ? QUALITY[format] : null;

  if (!bigger && bytes.length <= most) {
    if (!saysWhere(meta)) return { bytes: null, ...size };
    return { bytes: (format === "jpeg" && jpegWithoutPlace(bytes)) || (await sharp(bytes, { animated: moves }).autoOrient().keepIccProfile().toBuffer()), ...size };
  }
  if (moves || (!bigger && !quality)) throw tooHeavy("photo", limits.maxPictureMb);
  // What sharp isn't asked to keep - EXIF, and where it was taken with it - goes.
  const smaller = () => {
    const image = sharp(bytes).autoOrient().keepIccProfile();
    return bigger ? image.resize({ width: limits.maxSide, height: limits.maxSide, fit: "inside", withoutEnlargement: true }) : image;
  };
  const made = async (image: Sharp) => image.toBuffer({ resolveWithObject: true });
  for (const step of quality ?? [null]) {
    const { data, info } = await made(format && quality ? smaller().toFormat(format, { quality: step! }) : smaller());
    if (data.length <= most) return { bytes: data, width: info.width, height: info.height };
  }
  throw tooHeavy("photo", limits.maxPictureMb);
}
