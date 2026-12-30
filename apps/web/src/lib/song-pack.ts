import { extractNumericToken, isSystemFile, isWorkingFile, splitSongPack } from "@oneverse/core";
import { strFromU8, unzipSync } from "fflate";

/** What a bulk upload also takes, beside its kind's files: packs of songs (issue #1031). */
export const PACK_EXTENSIONS = [".zip", ".docx"] as const;

const extension = (name: string) => /\.[^./\\]+$/.exec(name)?.[0].toLowerCase() ?? "";

const decodeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");

/**
 * A Word document's paragraphs, each with its own line breaks. A section's
 * title ("Louange", styled as a heading, with no number) is left out, so it
 * isn't read as the end of the song before it.
 */
function docxParagraphs(bytes: Uint8Array): string[] {
  const xml = unzipSync(bytes, { filter: (file) => file.name === "word/document.xml" })["word/document.xml"];
  if (!xml) return [];
  const paragraphs: string[] = [];
  for (const [paragraph] of strFromU8(xml).matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const text = decodeXml(
      paragraph
        .replace(/<w:br[^>]*\/>/g, "\n")
        .replace(/<w:tab[^>]*\/>/g, " ")
        .replace(/<[^>]+>/g, ""),
    ).trim();
    const style = /<w:pStyle w:val="([^"]+)"/.exec(paragraph)?.[1] ?? "";
    if (/^(titre|heading|title)/i.test(style) && !/\d/.test(text)) continue;
    paragraphs.push(text);
  }
  return paragraphs;
}

/** One text file per song of a pack, named by its number, as a bulk upload matches files. */
function packFiles(blocks: string[]): File[] {
  return splitSongPack(blocks).map(
    (song) => new File([song.text], `${song.number} ${song.title.replace(/[\\/:*?"<>|]/g, "").slice(0, 80)}.txt`, { type: "text/plain" }),
  );
}

/**
 * A bulk upload's chosen files with its packs opened: a .zip's files, a Word
 * document cut into its songs, and a text file with no number in its name
 * cut the same way when it holds numbered songs. Other files stay as they are.
 */
export async function openPacks(files: File[]): Promise<File[]> {
  const out: File[] = [];
  for (const file of files) {
    const kind = extension(file.name);
    if (kind === ".zip") {
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (entry) => !entry.name.endsWith("/") && !isSystemFile(entry.name) && !isWorkingFile(`zip/${entry.name}`) });
      const inside = Object.entries(entries).map(([name, bytes]) => new File([bytes as BlobPart], name.split("/").pop()!));
      out.push(...(await openPacks(inside)));
    } else if (kind === ".docx") {
      out.push(...packFiles(docxParagraphs(new Uint8Array(await file.arrayBuffer()))));
    } else if (kind === ".txt" && !extractNumericToken(file.name)) {
      const songs = packFiles((await file.text()).split(/\n\s*\n/));
      out.push(...(songs.length > 1 ? songs : [file]));
    } else out.push(file);
  }
  return out;
}
