import { SHADER_COMMON } from "./shaders.js";
import { readIsf, type IsfShader } from "./isf.js";

/**
 * Built-in filters (issue #327): ISF shaders that change a slide's picture
 * or video, written to the same shader spec as the backgrounds
 * (docs/screen-shader-spec.md) and drawn by the same layer. Each reads the
 * picture from `sv_image`, already placed in its box (fitted and cropped),
 * its colours multiplied by its alpha, and gives back the same: where the
 * picture is clear, the slide shows through. What a filter draws is sized
 * against the box's height, so it looks the same in a thumbnail and on a
 * wall. Their names are in the locale files (`slidesApp.filters`).
 *
 * All four are adapted from Paper Shaders
 * (https://github.com/paper-design/shaders, Apache-2.0, Copyright 2026
 * Paper; licence and notice in packages/core/licenses/).
 */

const HEADER = (description: string, inputs: string[]) => `/*{
  "DESCRIPTION": "${description}",
  "CREDIT": "Paper Shaders (https://github.com/paper-design/shaders), Apache-2.0; adapted for Oneverse",
  "ISFVSN": "2",
  "CATEGORIES": ["Filter", "Oneverse", "Paper"],
  "INPUTS": [
    { "NAME": "sv_image", "TYPE": "image" },
    ${inputs.join(",\n    ")}
  ]
}*/
${SHADER_COMMON}`;
const float = (name: string, value: number, min = 0, max = 1) => `{ "NAME": "${name}", "TYPE": "float", "MIN": ${min}, "MAX": ${max}, "DEFAULT": ${value} }`;

/** The picture at a point, averaged over `size` pixels; and svPlace() undone: a point of the pattern back on the picture. */
const PICTURE = `
vec4 svPicture(vec2 uv, float size) { return textureLod(sv_image, clamp(uv, 0.0, 1.0), max(0.0, log2(max(size, 1.0)))); }
vec2 svUnplace(vec2 p) {
  vec2 q = mat2(SV_PLACE.x, SV_PLACE.y, -SV_PLACE.y, SV_PLACE.x) * (p / SV_PLACE.z) + SV_SHIFT;
  return q / vec2(SV_PLACE.w, 1.0) + 0.5;
}
vec2 svHash2(vec2 p) {
  p = fract(p * vec2(0.3183099, 0.3678794)) + 0.1;
  p += dot(p, p.yx + 19.19);
  return fract(vec2(p.x * p.y, p.x + p.y));
}
`;

const HALFTONE = `${HEADER("The picture as printed dots, bigger where it's darker, in its own colours or one ink.", [
  float("sv_size", 0.35),
  float("sv_density", 0.6),
  float("sv_contrast", 0.5),
  float("sv_softness", 0),
  float("sv_rotation", 15, -180, 180),
  `{ "NAME": "original", "LABEL": "Keep its colours", "TYPE": "bool", "DEFAULT": true }`,
  `{ "NAME": "ink", "LABEL": "Ink", "TYPE": "color", "DEFAULT": [0.09, 0.09, 0.13, 1] }`,
  `{ "NAME": "paper", "LABEL": "Paper", "TYPE": "color", "DEFAULT": [1, 1, 1, 1] }`,
])}${PICTURE}
void main() {
  vec2 uv = isf_FragNormCoord;
  float rows = mix(130.0, 14.0, pow(sv_size, 0.6));
  float cell = RENDERSIZE.y / rows;
  vec2 p = svPlace(uv) * rows;
  float edge = max(0.8 / cell, 0.02) + 0.35 * sv_softness;
  float shape = 0.0;
  vec3 colour = vec3(0.0);
  float weight = 0.0;
  for (int y = -1; y <= 1; y++) {
    float row = floor(p.y) + float(y);
    float shift = 0.5 * mod(row, 2.0);
    for (int x = -1; x <= 1; x++) {
      vec2 middle = vec2(floor(p.x - shift) + float(x) + 0.5 + shift, row + 0.5);
      vec4 picture = svPicture(svUnplace(middle / rows), cell);
      vec3 own = picture.rgb / max(picture.a, 0.0001);
      float light = dot(own, vec3(0.2126, 0.7152, 0.0722));
      light = clamp((light - 0.5) * mix(0.4, 2.6, sv_contrast) + 0.5, 0.0, 1.0);
      float radius = sqrt(1.0 - light) * mix(0.3, 0.95, sv_density);
      float one = radius < 0.02 ? 0.0 : 1.0 - smoothstep(radius - edge, radius + edge, length(p - middle));
      shape = max(shape, one);
      colour += own * one;
      weight += one;
    }
  }
  vec3 dots = original ? colour / max(weight, 0.0001) : ink.rgb;
  float cover = svPicture(uv, 1.0).a;
  gl_FragColor = vec4(mix(paper.rgb, dots, shape) * cover, cover);
}
`;

const LENS = `${HEADER("The picture through a lens: bulging or pinched, its colours splitting towards the edges.", [
  float("sv_distortion", 0.45, -1, 1),
  float("fringe", 0.5),
  float("sv_softness", 0.1),
  float("sv_swirl", 0, -1, 1),
  float("sv_grain", 0),
])}${PICTURE}
vec3 hueColour(float hue) {
  vec3 rgb = clamp(abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return rgb * rgb * (3.0 - 2.0 * rgb);
}
void main() {
  vec2 aspect = vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  vec2 from = (isf_FragNormCoord - 0.5) * aspect;
  // Bulging holds the corners still, pinching the nearest edges: either way it never looks past the picture.
  float bulge = abs(sv_distortion) * 1.35;
  float hold = sv_distortion > 0.0 ? 0.5 * length(aspect) : 0.5 * min(aspect.x, 1.0);
  float reach = max(length(from) / hold, 0.0001);
  if (bulge > 0.001) from *= (sv_distortion > 0.0 ? tan(reach * bulge) / tan(bulge) : atan(reach * tan(bulge)) / bulge) / reach;
  float turn = sv_swirl * 3.0 * pow(max(0.0, 1.0 - length(from) / (0.5 * length(aspect))), 2.0);
  from = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * from;
  // Seen several times along a line from the middle, each time through another colour.
  int count = sv_quality < 0.5 ? 9 : sv_quality < 1.5 ? 17 : 33;
  float spread = 0.3 * sv_softness * sv_softness + 0.12 * fringe * fringe;
  vec3 colour = vec3(0.0);
  vec3 weights = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 33; i++) {
    if (i >= count) break;
    float at = float(i) / float(count - 1);
    vec3 through = mix(vec3(1.0), hueColour(at * 0.66), fringe > 0.0 ? 1.0 : 0.0);
    vec4 seen = svPicture(from * (1.0 + (at - 0.5) * spread * 2.0 * min(1.0, length(from) * 2.0)) / aspect + 0.5, spread * RENDERSIZE.y / float(count));
    colour += seen.rgb * through;
    weights += through;
    alpha += seen.a;
  }
  colour /= max(weights, vec3(0.0001));
  alpha /= float(count);
  colour += (svHash(isf_FragNormCoord * 1000.0) - 0.5) * sv_grain * 0.35 * alpha;
  gl_FragColor = vec4(clamp(colour, 0.0, alpha), alpha);
}
`;

const PAPER = `${HEADER("The picture printed on paper that's been folded and crumpled.", [
  float("crumples", 0.45),
  float("folds", 0.4),
  float("fibers", 0.3),
  float("roughness", 0.3),
  float("sv_contrast", 0.5),
  float("sv_distortion", 0.3),
  `{ "NAME": "seed", "LABEL": "Another sheet", "TYPE": "long", "MIN": 1, "MAX": 40, "DEFAULT": 5 }`,
])}${PICTURE}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(svHash2(i).x, svHash2(i + vec2(1.0, 0.0)).x, f.x), mix(svHash2(i + vec2(0.0, 1.0)).x, svHash2(i + vec2(1.0, 1.0)).x, f.x), f.y);
}
vec2 cellTilt(vec2 cell) {
  vec2 r = svHash2(cell + 31.7);
  float angle = r.x * 6.28318;
  return vec2(cos(angle), sin(angle)) * mix(0.3, 1.5, r.y * r.y);
}
/* Flat facets, each leaning its own way, with a crease where two meet; how far from the nearest crease in z. */
vec3 facets(vec2 p) {
  vec2 base = floor(p);
  float near = 9.0;
  float next = 9.0;
  vec2 a = vec2(0.0);
  vec2 b = vec2(0.0);
  vec2 ca = vec2(0.0);
  vec2 cb = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 cell = base + vec2(float(x), float(y));
    vec2 at = cell + 0.05 + 0.9 * svHash2(cell + float(seed) * 7.3);
    vec2 away = p - at;
    float far = dot(away, away);
    if (far < near) { next = near; b = a; cb = ca; near = far; a = at; ca = cell; }
    else if (far < next) { next = far; b = at; cb = cell; }
  }
  float crease = (next - near) / (2.0 * max(length(a - b), 0.0001));
  float flatness = smoothstep(0.0, 0.16, crease);
  vec2 lean = mix(0.5 * (cellTilt(ca + float(seed)) + cellTilt(cb + float(seed))), cellTilt(ca + float(seed)), flatness);
  return vec3(lean, crease);
}
void main() {
  vec2 uv = isf_FragNormCoord;
  vec2 p = (uv - 0.5) * vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  vec2 light = normalize(vec2(-0.6, 0.8));
  vec2 wander = vec2(noise(p * 5.0 + float(seed)), noise(p * 5.0 + float(seed) + 40.0)) - 0.5;
  vec2 lean = vec2(0.0);
  vec2 push = vec2(0.0);
  if (crumples > 0.0) {
    vec3 big = facets(p * 2.6 + wander * 0.25);
    vec3 small = facets(p * 6.5 + wander * 0.4 + 17.0);
    lean += crumples * (big.xy * 0.5 + small.xy * 0.22);
    push += crumples * big.xy * 0.02;
  }
  float ink = 1.0;
  if (folds > 0.0) {
    // Folded in three across and two down, as a letter is.
    vec2 g = p * vec2(1.7, 2.0) + vec2(0.5, 0.0) + wander * 0.012;
    vec2 off = fract(g + 0.5) - 0.5;
    vec2 near = exp(-abs(off) * 9.0);
    lean += folds * sign(off) * near * 0.75;
    push += folds * sign(off) * near * 0.006;
    vec2 line = 1.0 - smoothstep(vec2(0.0), vec2(0.012), abs(off));
    ink = 1.0 - folds * 0.45 * max(line.x, line.y) * (0.4 + 0.6 * noise(p * 60.0));
  }
  float shade = dot(lean, light) * 0.55;
  float fine = 0.0;
  if (roughness > 0.0) fine += roughness * (noise(p * 260.0) * 0.6 + noise(p * 520.0 + 9.0) * 0.4 - 0.5) * 0.5;
  if (fibers > 0.0) {
    // Short hairs, each run of them another way.
    float thread = 0.0;
    for (int i = 0; i < 3; i++) {
      float angle = float(i) * 1.1 + noise(p * 3.0 + float(i) * 13.0) * 2.5;
      vec2 q = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * p;
      thread += pow(noise(q * vec2(28.0, 330.0) + float(i) * 51.0 + float(seed)), 5.0);
    }
    fine -= fibers * thread * 0.35;
  }
  vec4 picture = svPicture(uv + push * sv_distortion * 2.0, 1.0);
  float amount = mix(0.35, 1.5, sv_contrast);
  // Shade darkens the print, light lifts it towards the paper's white.
  float lit = (shade + fine) * amount;
  vec3 colour = picture.rgb / max(picture.a, 0.0001);
  colour = mix(vec3(0.97, 0.96, 0.94), colour, 0.94) * vec3(1.0, 0.995, 0.98);
  colour = lit < 0.0 ? colour * exp(lit * 1.6) : mix(colour, vec3(1.0), min(0.75, lit * 0.6));
  colour = mix(vec3(0.95, 0.94, 0.92), colour, ink);
  gl_FragColor = vec4(clamp(colour, 0.0, 1.0) * picture.a, picture.a);
}
`;

const GLASS = `${HEADER("The picture behind ribbed glass.", [
  float("sv_size", 0.45),
  float("sv_distortion", 0.5),
  float("sv_softness", 0.15),
  float("wave", 0),
  float("shadows", 0.35),
  float("highlights", 0.25),
  float("sv_rotation", 0, -180, 180),
])}${PICTURE}
void main() {
  vec2 uv = isf_FragNormCoord;
  float ribs = mix(70.0, 5.0, pow(sv_size, 0.6));
  vec2 p = svPlace(uv) * ribs;
  float x = p.x + wave * 1.6 * sin(p.y * 0.55);
  float at = fract(x);
  float px = ribs / RENDERSIZE.y;
  // Each rib bends what's behind it more towards one side, as a prism.
  float inside = smoothstep(0.0, 0.18, at) * smoothstep(1.0, 0.82, at);
  float bend = (0.5 - pow(1.5 * at, 3.0)) * inside * sv_distortion * 1.6;
  int count = sv_quality < 0.5 ? 5 : sv_quality < 1.5 ? 9 : 17;
  vec4 seen = vec4(0.0);
  float total = 0.0;
  float blur = sv_softness * sv_softness * 0.35 * ribs;
  for (int i = 0; i < 17; i++) {
    if (i >= count) break;
    float step = 2.0 * float(i) / float(count - 1) - 1.0;
    float one = exp(-2.5 * step * step);
    seen += one * svPicture(svUnplace((p + vec2(bend, step * blur)) / ribs), 2.0 * blur * RENDERSIZE.y / ribs / float(count));
    total += one;
  }
  seen /= total;
  float dark = shadows * shadows * 0.9 * pow(at, 1.6);
  float shine = highlights * (1.0 - smoothstep(0.0, max(0.05, 2.0 * px), min(at, 1.0 - at)));
  vec3 colour = seen.rgb * (1.0 - dark);
  colour = mix(colour, vec3(seen.a), shine * 0.6);
  gl_FragColor = vec4(colour, seen.a);
}
`;

/** The built-in filters, by id. */
export const PICTURE_FILTERS: { id: string; source: string }[] = [
  { id: "halftone", source: HALFTONE },
  { id: "lens", source: LENS },
  { id: "paper", source: PAPER },
  { id: "glass", source: GLASS },
];

export function pictureFilter(id: string | null | undefined): string | undefined {
  return PICTURE_FILTERS.find((one) => one.id === id)?.source;
}

/** The input a filter reads the picture from: the shader spec's, or what ISF filters made for other apps call it. */
export function isFilterPicture(name: string): boolean {
  return name === "sv_image" || name === "inputImage";
}

/** A shader read as a filter: an ISF shader with a picture to change, or why it isn't one. */
export function readPictureFilter(source: unknown): IsfShader | { error: string } {
  const shader = readIsf(source);
  if ("error" in shader) return shader;
  return shader.inputs.some((input) => input.type === "image" && isFilterPicture(input.name)) ? shader : { error: "The shader has no picture to change: a filter declares an image input named sv_image or inputImage" };
}
