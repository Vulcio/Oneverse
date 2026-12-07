import { BRAND_LOGO_KINDS, readBrand, type BrandLogoKind, type DeckBrandView } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { brandAssetUrl } from "../brands/brand-assets.js";

/** What a deck reads of its brand kit (issue #648): its colours, fonts and logos. */
export const DECK_BRAND_SELECT = {
  select: {
    id: true,
    name: true,
    colors: true,
    fonts: true,
    assets: { select: { id: true, kind: true, storageKey: true }, where: { kind: { in: [...BRAND_LOGO_KINDS, "font"] } } },
  },
} as const satisfies Prisma.Deck$brandArgs;
type DeckBrandRow = Prisma.BrandGetPayload<typeof DECK_BRAND_SELECT>;

/** A deck's brand as its slides use it: fonts by role (a built-in family, or an uploaded one's signed address), logos with theirs. */
export function presentDeckBrand(brand: DeckBrandRow | null): DeckBrandView | null {
  if (!brand) return null;
  const { colors, fonts } = readBrand(brand);
  const assets = new Map(brand.assets.map((asset) => [asset.id, asset]));
  const shownFonts: DeckBrandView["fonts"] = {};
  for (const [role, font] of Object.entries(fonts) as [keyof DeckBrandView["fonts"], (typeof fonts)[keyof typeof fonts]][]) {
    if (!font) continue;
    if ("family" in font) shownFonts[role] = { family: font.family };
    else {
      const asset = assets.get(font.assetId);
      if (asset?.kind === "font") shownFonts[role] = { id: asset.id, url: brandAssetUrl(asset.id, asset.storageKey) };
    }
  }
  const logos = brand.assets.filter((asset) => (BRAND_LOGO_KINDS as readonly string[]).includes(asset.kind)).map((asset) => ({ id: asset.id, kind: asset.kind as BrandLogoKind, url: brandAssetUrl(asset.id, asset.storageKey) }));
  return { id: brand.id, name: brand.name, colors, fonts: shownFonts, logos };
}
