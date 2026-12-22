import { deckPictureRect, isFilterPicture, pictureFilter, readIsfValues, readPictureFilter, type DeckFileView, type DeckFilter, type IsfValue } from "@oneverse/core";
import { useEffect, useState } from "react";
import { buildShaderProgram, type ShaderProgram } from "./shader-program";

/** The most pixels a filter draws, on the long side; and the fewest, so its pattern stays right in a thumbnail, which shrinks it. */
const MAX_SIDE = 1920;
const MIN_SIDE = 480;

type Crop = Parameters<typeof deckPictureRect>[3];
type Fit = Parameters<typeof deckPictureRect>[2];

export interface FilterDrawing {
  /** The filter's shader, as ISF writes it, and its controls' values as saved. */
  source: string;
  values: Record<string, IsfValue>;
  /** The picture or a video's frame, its own size, and the box it's shown in. */
  picture: CanvasImageSource;
  natural: { width: number; height: number };
  box: { w: number; h: number };
  fit: Fit;
  crop?: Crop;
  /** Pixels to a unit of the box. */
  scale: number;
  /** A video's time; 0 for a picture, which stays still. */
  time?: number;
  quality?: number;
}

/**
 * One WebGL 2 drawer for the whole page (issue #327): a browser keeps only
 * some sixteen of them, and a deck's thumbnails can hold far more filtered
 * pictures. Each picture is drawn here, then copied to its own canvas.
 */
interface Drawer {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  input: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  texture: WebGLTexture;
  empty: WebGLTexture;
  programs: Map<string, ShaderProgram | string>;
}
let drawer: Drawer | null = null;

function openDrawer(): Drawer | null {
  if (drawer && !drawer.gl.isContextLost()) return drawer;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: true });
  const input = document.createElement("canvas");
  const context = input.getContext("2d");
  if (!gl || !context) return null;
  const texture = gl.createTexture()!;
  const empty = gl.createTexture()!;
  for (const [one, small] of [[texture, gl.LINEAR_MIPMAP_LINEAR], [empty, gl.LINEAR]] as const) {
    gl.bindTexture(gl.TEXTURE_2D, one);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  drawer = { gl, canvas, input, context, texture, empty, programs: new Map() };
  return drawer;
}

/** A shader made ready once, or why it can't be drawn. */
function programOf({ gl, programs }: Drawer, source: string): ShaderProgram | string {
  const known = programs.get(source);
  if (known) return known;
  const shader = readPictureFilter(source);
  const program = "error" in shader ? shader.error : buildShaderProgram(gl, shader);
  programs.set(source, program);
  return program;
}

/** Draws a filtered picture into `target`, sized to suit; says why it can't (no WebGL 2, a shader that doesn't compile, a picture from elsewhere that can't be read). */
export function drawFilter(target: HTMLCanvasElement, drawing: FilterDrawing): { error: string } | null {
  const open = openDrawer();
  if (!open) return { error: "WebGL 2 isn't available" };
  const { gl, canvas, input, context } = open;
  const program = programOf(open, drawing.source);
  if (typeof program === "string") return { error: program };
  const { box } = drawing;
  const side = Math.max(box.w, box.h, 1);
  const scale = Math.min(MAX_SIDE, Math.max(MIN_SIDE, side * drawing.scale)) / side;
  const width = Math.max(1, Math.round(box.w * scale));
  const height = Math.max(1, Math.round(box.h * scale));
  for (const one of [canvas, input, target]) {
    if (one.width !== width) one.width = width;
    if (one.height !== height) one.height = height;
  }
  try {
    // The picture where it's shown, fitted and cropped: the filter is drawn over what's seen of it.
    const at = deckPictureRect(box, drawing.natural, drawing.fit, drawing.crop);
    context.clearRect(0, 0, width, height);
    context.drawImage(drawing.picture, at.x * scale, at.y * scale, at.w * scale, at.h * scale);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, open.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input);
    gl.generateMipmap(gl.TEXTURE_2D);
  } catch (error) {
    // A picture another site doesn't let a page read leaves the canvas unusable: a new one next time.
    drawer = null;
    return { error: error instanceof Error ? error.message : "The picture can't be read" };
  }
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, open.empty);
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(program.program);
  const { set, inputs } = program;
  const values = readIsfValues(inputs, drawing.values);
  const time = drawing.time ?? 0;
  set.float("TIME", time);
  set.float("TIMEDELTA", 0);
  set.vec2("RENDERSIZE", [width, height]);
  set.int("FRAMEINDEX", 0);
  set.vec4("DATE", [0, 0, 0, 0]);
  set.float("sv_speed", 1);
  set.float("sv_quality", drawing.quality ?? 2);
  const turn = ((typeof values.sv_rotation === "number" ? values.sv_rotation : 0) * Math.PI) / 180;
  const zoom = Math.max(0.01, typeof values.sv_scale === "number" ? values.sv_scale : 1);
  set.vec4("SV_PLACE", [Math.cos(turn), Math.sin(turn), 1 / zoom, width / height]);
  set.vec2("SV_SHIFT", Array.isArray(values.sv_offset) ? values.sv_offset : [0, 0]);
  for (const one of inputs) {
    const value = values[one.name];
    if (one.type === "image" || one.type === "audio" || one.type === "audioFFT") set.int(one.name, isFilterPicture(one.name) ? 0 : 1);
    else if (typeof value === "boolean") set.int(one.name, value ? 1 : 0);
    else if (typeof value === "number") (one.type === "long" ? set.int : set.float)(one.name, value);
    else if (Array.isArray(value)) (one.type === "color" ? set.vec4 : set.vec2)(one.name, value);
    // What only a screen's background has (its theme's colours, effects): the shader's own default, or nothing.
    else if (one.type === "color" && Array.isArray(one.default)) set.vec4(one.name, one.default);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const out = target.getContext("2d");
  if (!out || gl.isContextLost()) return { error: "The GPU stopped drawing it" };
  out.clearRect(0, 0, width, height);
  out.drawImage(canvas, 0, 0);
  return null;
}

/** A picture loaded so its colours can be read; null when it can't be. */
export function loadPicture(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** A filtered picture on its own, as a PNG's data: address, for a file that can't filter it itself (a PowerPoint); null when it can't be drawn. */
export async function filteredPictureData(filter: DeckFilter, files: Pick<DeckFileView, "id" | "url">[], drawing: Pick<FilterDrawing, "box" | "fit" | "crop"> & { url: string }): Promise<string | null> {
  const [source, picture] = await Promise.all([filterSource(filter, files), loadPicture(drawing.url)]);
  if (!source || !picture) return null;
  const canvas = document.createElement("canvas");
  const problem = drawFilter(canvas, { ...drawing, source, values: filter.values, picture, natural: { width: picture.naturalWidth, height: picture.naturalHeight }, scale: 1 });
  return problem ? null : canvas.toDataURL("image/png");
}

const sources = new Map<string, Promise<string>>();
/** A filter's shader: a built-in one's, or the deck's file's, fetched once; null when there's none. */
export function filterSource(filter: DeckFilter, files: Pick<DeckFileView, "id" | "url">[]): Promise<string | null> | string | null {
  if (filter.builtIn) return pictureFilter(filter.builtIn) ?? null;
  const url = files.find((file) => file.id === filter.file)?.url;
  if (!url) return null;
  const known = sources.get(url);
  if (known) return known;
  const fetched = fetch(url).then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))));
  sources.set(url, fetched);
  // Tried again the next time it's shown.
  fetched.catch(() => sources.delete(url));
  return fetched.catch(() => null);
}

/** The filter's shader while a component shows it: undefined while it's fetched, null when it can't be had. */
export function useFilterSource(filter: DeckFilter | undefined, files: Pick<DeckFileView, "id" | "url">[]): string | null | undefined {
  const now = filter?.builtIn ? (pictureFilter(filter.builtIn) ?? null) : undefined;
  const url = filter?.file ? files.find((file) => file.id === filter.file)?.url : undefined;
  const [fetched, setFetched] = useState<{ url: string | undefined; source: string | null } | null>(null);
  useEffect(() => {
    if (!filter?.file) return;
    let gone = false;
    void Promise.resolve(filterSource(filter, files)).then((source) => !gone && setFetched({ url, source }));
    return () => {
      gone = true;
    };
    // Its address says which file it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter?.file, url]);
  if (!filter) return null;
  return filter.file ? (fetched && fetched.url === url ? fetched.source : undefined) : now;
}
