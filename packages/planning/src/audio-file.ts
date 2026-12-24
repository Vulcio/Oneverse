/** The sounds every browser plays, as the server takes them (issue #909): nothing converts them. */
const TYPES: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", weba: "audio/webm", flac: "audio/flac" };
export const AUDIO_ACCEPT = [...new Set(Object.values(TYPES)), "audio/x-m4a", ...Object.keys(TYPES).map((extension) => `.${extension}`)].join(",");

/** A track as it's sent, its type said by its name, as systems call the same kind differently; null for a kind that isn't taken (WMA, AIFF). */
export function audioFile(file: File): File | null {
  const type = TYPES[/\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? ""];
  if (type) return file.type === type ? file : new File([file], file.name, { type });
  return Object.values(TYPES).includes(file.type) ? file : null;
}

/** How long it lasts, in seconds; null when this browser can't play it. */
export async function audioLength(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);
  const audio = document.createElement("audio");
  audio.preload = "metadata";
  try {
    return await new Promise<number | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), 15_000);
      const done = (length: number | null) => {
        clearTimeout(timer);
        resolve(length);
      };
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration)) return done(audio.duration);
        // Recorded by a browser, a file may not say its length until it's been to its end.
        audio.ondurationchange = () => Number.isFinite(audio.duration) && done(audio.duration);
        audio.currentTime = 1e7;
      };
      audio.onerror = () => done(null);
      audio.src = url;
    });
  } finally {
    audio.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
