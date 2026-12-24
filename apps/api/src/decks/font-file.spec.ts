import { brotliCompressSync, deflateSync } from "node:zlib";
import { describe, expect, it } from "vite-plus/test";
import { fontFileType } from "./font-file.js";

const os2 = (fsType: number) => {
  const table = Buffer.alloc(96);
  table.writeUInt16BE(fsType, 8);
  return table;
};
const HEAD = Buffer.alloc(54, 1);

function truetype(fsType: number, kind = 0x00010000): Buffer {
  const head = Buffer.alloc(12 + 32);
  head.writeUInt32BE(kind, 0);
  head.writeUInt16BE(2, 4);
  [["head", HEAD, 44], ["OS/2", os2(fsType), 98]].forEach(([tag, table, from], i) => {
    head.write(tag as string, 12 + i * 16, "latin1");
    head.writeUInt32BE(from as number, 20 + i * 16);
    head.writeUInt32BE((table as Buffer).length, 24 + i * 16);
  });
  return Buffer.concat([head, HEAD, os2(fsType)]);
}

function woff(fsType: number): Buffer {
  const packed = deflateSync(os2(fsType));
  const head = Buffer.alloc(44 + 20);
  head.write("wOFF", 0, "latin1");
  head.writeUInt32BE(0x00010000, 4);
  head.writeUInt16BE(1, 12);
  head.write("OS/2", 44, "latin1");
  head.writeUInt32BE(64, 48);
  head.writeUInt32BE(packed.length, 52);
  head.writeUInt32BE(96, 56);
  return Buffer.concat([head, packed]);
}

/** Its glyphs packed WOFF2's own way first, so that OS/2 starts after their packed length, not their whole one. */
function woff2(fsType: number): Buffer {
  const glyphs = Buffer.alloc(200, 7);
  const packed = brotliCompressSync(Buffer.concat([glyphs, os2(fsType)]));
  const head = Buffer.alloc(48);
  head.write("wOF2", 0, "latin1");
  head.writeUInt32BE(0x00010000, 4);
  head.writeUInt16BE(3, 12);
  head.writeUInt32BE(packed.length, 20);
  // glyf (10): 300 long, 200 packed; loca (11): 40 long, 0 packed; OS/2 (6): 96 long.
  return Buffer.concat([head, Buffer.from([10, 0x82, 0x2c, 0x81, 0x48, 11, 40, 0, 6, 96]), packed]);
}

describe("a font added to a deck", () => {
  it("is told by its first bytes, packed for the web or not", () => {
    expect(fontFileType(truetype(0))).toBe("font/ttf");
    expect(fontFileType(truetype(0, 0x4f54544f))).toBe("font/otf");
    expect(fontFileType(woff(0))).toBe("font/woff");
    expect(fontFileType(woff2(0))).toBe("font/woff2");
  });

  it("is refused when its maker doesn't let it be embedded", () => {
    for (const make of [truetype, woff, woff2]) {
      expect(fontFileType(make(0x0002))).toBe("restricted");
      expect(fontFileType(make(0x0200))).toBe("restricted");
      // To print and preview, or to edit, is allowed.
      expect(fontFileType(make(0x0004))).not.toBe("restricted");
      expect(fontFileType(make(0x0008))).not.toBe("restricted");
    }
  });

  it("is refused when it isn't one, or is cut short", () => {
    expect(fontFileType(Buffer.from("<svg onload=alert(1)>"))).toBe("unreadable");
    expect(fontFileType(Buffer.alloc(0))).toBe("unreadable");
    expect(fontFileType(woff2(0).subarray(0, 60))).toBe("unreadable");
    expect(fontFileType(Buffer.from("ttcf\0\0\0\0\0\0\0\0"))).toBe("unreadable");
  });
});
