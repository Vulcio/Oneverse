import heifWasm from "libheif-js/libheif-wasm/libheif.wasm?url";

/** The photos every browser shows, as the server takes them. */
const SHOWN = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"];
/** What the file picker offers: an iPhone's own format (HEIC) too, made a JPEG here. */
export const PHOTO_ACCEPT = [...SHOWN, "image/heic", "image/heif", ".heic", ".heif"].join(",");
/** A converted photo's longest side: a 4K screen's. */
const LONGEST = 3840;

const isHeic = (file: File) => /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

/**
 * A photo as it's sent (issue #906): as it is when browsers show it, a
 * JPEG made from it here when it's a HEIC; null for anything else.
 */
export async function photoFile(file: File): Promise<File | null> {
  if (SHOWN.includes(file.type)) return file;
  if (!isHeic(file)) return null;
  const drawn = (await decodedByBrowser(file)) ?? (await decodedByLibheif(file));
  const scale = Math.min(1, LONGEST / Math.max(drawn.width, drawn.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(drawn.width * scale);
  canvas.height = Math.round(drawn.height * scale);
  canvas.getContext("2d")!.drawImage(drawn, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("The photo couldn't be converted");
  return new File([blob], file.name.replace(/\.hei[cf]$/i, "") + ".jpg", { type: "image/jpeg" });
}

/** Safari reads HEIC itself. */
const decodedByBrowser = (file: File) => createImageBitmap(file).catch(() => null);

/** What's used of libheif (LGPL-3.0), half a megabyte, loaded the first time a browser that can't read HEIC meets one. */
interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(into: ImageData, done: (drawn: ImageData | null) => void): void;
  free(): void;
}
interface Libheif {
  HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] };
}
let libheif: Promise<Libheif> | null = null;

function loadLibheif(): Promise<Libheif> {
  libheif ??= (async () => {
    const [{ default: start }, answer] = await Promise.all([import("libheif-js/libheif-wasm/libheif.js"), fetch(heifWasm)]);
    if (!answer.ok) throw new Error(`libheif: ${answer.status}`);
    return (start as unknown as (options: { wasmBinary: ArrayBuffer }) => Libheif | Promise<Libheif>)({ wasmBinary: await answer.arrayBuffer() });
  })();
  libheif.catch(() => (libheif = null));
  return libheif;
}

async function decodedByLibheif(file: File): Promise<HTMLCanvasElement> {
  const { HeifDecoder } = await loadLibheif();
  const images = new HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
  const image = images[0];
  if (!image) throw new Error("The photo can't be read");
  try {
    const pixels = new ImageData(image.get_width(), image.get_height());
    await new Promise<void>((resolve, reject) => image.display(pixels, (drawn) => (drawn ? resolve() : reject(new Error("The photo can't be read")))));
    const canvas = document.createElement("canvas");
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    canvas.getContext("2d")!.putImageData(pixels, 0, 0);
    return canvas;
  } finally {
    for (const one of images) one.free();
  }
}
