import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeWav } from "@oneverse/core";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { measureWaveform, probeAudio } from "./ffmpeg.js";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasFfmpeg)("reading a file with ffmpeg", () => {
  const dir = mkdtempSync(join(tmpdir(), "oneverse-ffmpeg-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name: string, content: string | Uint8Array) => {
    writeFileSync(join(dir, name), content);
    return join(dir, name);
  };
  const other = file("other.wav", encodeWav(new Float32Array(8000).fill(0.5), 8000));

  it("reads a sound file, whatever it's called", async () => {
    expect(await probeAudio(other)).toMatchObject({ seconds: 1, channels: 1 });
  });

  it.each([
    ["a list of files", "ffconcat version 1.0\nfile other.wav\n"],
    ["a playlist", `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${other}\n#EXT-X-ENDLIST\n`],
  ])("doesn't open the files %s names", async (_, content) => {
    const list = file("upload.m3u8", content);
    expect(await probeAudio(list)).toBeNull();
    await expect(measureWaveform(list)).rejects.toThrow();
  });
});
