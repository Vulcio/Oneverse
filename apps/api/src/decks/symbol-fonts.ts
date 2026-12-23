/**
 * Fonts whose letters are signs (Symbol, Wingdings, Zapf Dingbats and its twin Monotype Sorts): what they show, as Unicode's own letters, so any font draws them.
 * Screens don't have these fonts, and would show an "ü" for a tick.
 */

/** The Symbol font's letters (Greek, and an equation's signs), from its "space" on. */
const SYMBOL =
  " !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼" + " ".repeat(33) + "€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪ 〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭ ";

/** Wingdings' signs people use in words: ticks, arrows, faces, boxes, crosses, stars. */
const WINGDINGS: Record<number, string> = {
  0x20: " ", 0x21: "✏", 0x22: "✂", 0x28: "☎", 0x29: "✆", 0x2a: "✉", 0x36: "⌛", 0x3f: "✍", 0x41: "✌", 0x43: "👍", 0x44: "👎", 0x45: "☜", 0x46: "☞", 0x47: "☝", 0x48: "☟",
  0x4a: "☺", 0x4b: "😐", 0x4c: "☹", 0x4d: "💣", 0x4e: "☠", 0x51: "✈", 0x52: "☼", 0x53: "💧", 0x54: "❄", 0x55: "✞", 0x56: "✞", 0x57: "✠", 0x58: "✠", 0x59: "✡", 0x5a: "☪",
  0x6c: "●", 0x6d: "❍", 0x6e: "■", 0x6f: "□", 0x70: "□", 0x71: "❑", 0x72: "❒", 0x73: "⬧", 0x74: "⧫", 0x75: "◆", 0x76: "❖", 0x77: "⬥", 0x7b: "❀", 0x7c: "✿", 0x7d: "❝", 0x7e: "❞",
  0x9e: "·", 0x9f: "•", 0xa0: " ", 0xa1: "○", 0xa4: "◉", 0xa5: "◎", 0xa7: "▪", 0xa8: "◻", 0xaa: "✦", 0xab: "★", 0xac: "✶", 0xad: "✴", 0xae: "✹", 0xb6: "✰",
  0xd5: "⌫", 0xd6: "⌦", 0xd8: "➢", 0xdc: "➲", 0xdf: "←", 0xe0: "→", 0xe1: "↑", 0xe2: "↓", 0xe3: "↖", 0xe4: "↗", 0xe5: "↙", 0xe6: "↘", 0xe7: "🡸", 0xe8: "➔", 0xe9: "🡹", 0xea: "🡻",
  0xef: "⇦", 0xf0: "⇨", 0xf1: "⇧", 0xf2: "⇩", 0xf3: "⬄", 0xf4: "⇳", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑",
};
for (let digit = 0; digit <= 10; digit += 1) {
  // Numbers in a ring, then in a disc.
  WINGDINGS[0x80 + digit] = digit ? String.fromCharCode(0x245f + digit) : "⓪";
  WINGDINGS[0x8b + digit] = digit ? String.fromCharCode(0x2775 + digit) : "⓿";
}

/** Zapf Dingbats' signs: Unicode took them in the font's own order, but for those it had already. */
const DINGBATS: Record<number, string> = {
  0x20: " ", 0x25: "☎", 0x2a: "☛", 0x2b: "☞", 0x48: "★", 0x6c: "●", 0x6e: "■", 0x73: "▲", 0x74: "▼", 0x75: "◆", 0x77: "◗", 0xa8: "♣", 0xa9: "♦", 0xaa: "♥", 0xab: "♠", 0xd5: "→", 0xd6: "↔", 0xd7: "↕",
};
for (let code = 0x21; code <= 0x7e; code += 1) DINGBATS[code] ??= String.fromCharCode(0x2701 + code - 0x21);
for (let code = 0xa1; code <= 0xfe; code += 1) if (code !== 0xf0) DINGBATS[code] ??= String.fromCharCode(code >= 0xac && code <= 0xb5 ? 0x2460 + code - 0xac : 0x2761 + code - 0xa1);

/** Whether a font's letters are signs, known here or not. */
export const isSignFont = (font: string) => /^symbol$|wingdings|webdings|dingbats|monotype sorts/i.test(font.trim());

/** What words in such a font show; null for another font, or a sign that has no letter here. */
export function signsOf(font: string, words: string): string | null {
  const name = font.trim().toLowerCase();
  const sign = name === "symbol" ? (code: number) => SYMBOL[code - 32] : name === "wingdings" ? (code: number) => WINGDINGS[code] : /dingbats|monotype sorts/.test(name) ? (code: number) => DINGBATS[code] : null;
  if (!sign) return null;
  let shown = "";
  for (const char of words) {
    // Written as the font's own letter, or in the place Unicode keeps for such fonts (U+F000 on); anything else is a letter already.
    const code = char.charCodeAt(0);
    const own = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
    const found = char === "\n" || char === "\t" || own > 0xff ? char : sign(own);
    if (found === undefined) return null;
    shown += found;
  }
  return shown;
}
