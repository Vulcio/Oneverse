/** The videos a set takes, as they are (issue #906): nothing converts them. */
const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
export const VIDEO_ACCEPT = "video/mp4,video/quicktime,video/x-m4v,video/webm,.mp4,.m4v,.mov,.webm";

/** A video as it's sent, its type said where the system doesn't know it; null for a kind that isn't taken (MKV, AVI). */
export function videoFile(file: File): File | null {
  const type = TYPES[/\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? ""];
  if (VIDEO_ACCEPT.split(",").includes(file.type)) return file;
  return type ? new File([file], file.name, { type }) : null;
}

/** How long it lasts, in seconds; null when this browser can't play its pictures (HEVC in many, ProRes). */
export async function videoLength(file: File): Promise<number | null> {
  // A MOV read as the MP4 it's served as, as the screens will.
  const url = URL.createObjectURL(file.type === "video/webm" ? file : new Blob([file], { type: "video/mp4" }));
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "metadata";
  try {
    return await new Promise<number | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), 15_000);
      const done = (length: number | null) => {
        clearTimeout(timer);
        resolve(length);
      };
      // Its sound alone plays when only its pictures can't be read: no width then.
      video.onloadedmetadata = () => done(video.videoWidth > 0 && Number.isFinite(video.duration) ? video.duration : null);
      video.onerror = () => done(null);
      video.src = url;
    });
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
