import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { SongbookSection } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { ImageService } from "../images/image.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";

/** Whose sections: a songbook's or a catalogue's. */
export type SectionsOwner = { songbookId: string } | { catalogId: string };

/**
 * Sections' pictures (issue #1075), a printed volume's cover say. One is
 * stored first, whole and small, and a section then names it by its key
 * (`image`) as the sections are saved: `claim()` with that save, `prune()` after it.
 */
@Injectable()
export class SectionImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly images: ImageService,
  ) {}

  async add(owner: SectionsOwner, upload: Buffer): Promise<{ image: string }> {
    if ("catalogId" in owner && !(await this.prisma.client.songbookCatalog.count({ where: { id: owner.catalogId } }))) throw new NotFoundException("Songbook catalog not found");
    const { body, contentType } = await this.images.normalizeCover(upload);
    const { hash } = await this.storage.put(body, contentType);
    await this.prisma.client.sectionImage.createMany({ data: [{ ...owner, storageKey: hash }], skipDuplicates: true });
    return { image: hash };
  }

  /** Only a section's picture: keys are content hashes shared with private files. */
  async get(key: string, size?: number): Promise<{ body: Buffer; contentType: string }> {
    if (!(await this.prisma.client.sectionImage.count({ where: { storageKey: key } }))) throw new NotFoundException("Picture not found");
    if (size !== undefined && Number.isFinite(size)) return this.images.resize(key, () => this.storage.get(key), size);
    return { body: await this.storage.get(key), contentType: "image/webp" };
  }

  /** Throws unless each picture is the owner's; one of the catalogue a songbook was started from becomes the songbook's too. */
  async claim(tx: Prisma.TransactionClient, owner: SectionsOwner, sections: SongbookSection[], sourceCatalogId?: string | null): Promise<void> {
    const named = keysOf(sections);
    if (named.length === 0) return;
    const theirs = await tx.sectionImage.findMany({ where: { storageKey: { in: named }, OR: [owner, ...(sourceCatalogId ? [{ catalogId: sourceCatalogId }] : [])] }, select: { storageKey: true } });
    const known = new Set(theirs.map((row) => row.storageKey));
    if (named.some((key) => !known.has(key))) throw new BadRequestException("A section's image isn't one of its own: send the picture first");
    await tx.sectionImage.createMany({ data: named.map((storageKey) => ({ ...owner, storageKey })), skipDuplicates: true });
  }

  /** Drops the owner's pictures its saved sections don't name any more. */
  async prune(owner: SectionsOwner, sections: SongbookSection[]): Promise<void> {
    const gone = await this.prisma.client.sectionImage.findMany({ where: { ...owner, storageKey: { notIn: keysOf(sections) } }, select: { id: true, storageKey: true } });
    if (gone.length === 0) return;
    await this.prisma.client.sectionImage.deleteMany({ where: { id: { in: gone.map((row) => row.id) } } });
    await this.storage.deleteUnreferenced(gone.map((row) => row.storageKey));
  }
}

function keysOf(sections: SongbookSection[]): string[] {
  return [...new Set(sections.flatMap((section) => (section.image ? [section.image] : [])))];
}
