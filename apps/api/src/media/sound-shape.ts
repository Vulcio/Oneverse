/** How many levels a sound's shape has: enough for a tile. */
const BARS = 80;

/** A waveform's levels (0 to 255, any number of them) as the few a tile draws, from 0 to 100: the loudest of each stretch. */
export function soundShape(peaks: Uint8Array): number[] {
  if (peaks.length === 0) return [];
  const bars = Math.min(BARS, peaks.length);
  return Array.from({ length: bars }, (_, bar) => {
    let loudest = 0;
    for (let i = Math.floor((bar * peaks.length) / bars); i < Math.floor(((bar + 1) * peaks.length) / bars); i++) loudest = Math.max(loudest, peaks[i]!);
    return Math.round((loudest / 255) * 100);
  });
}
