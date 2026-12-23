import { describe, expect, it } from "vite-plus/test";
import { compact, Exact } from "./compact.js";

describe("compact (issue #751)", () => {
  it("leaves out empty, null and false fields, and signed picture addresses", () => {
    expect(compact({ a: 1, b: null, c: "", d: false, e: [], f: {}, g: { h: undefined }, imageUrl: "https://x", list: [{ id: "x", avatarUrl: "y", ok: true }] })).toEqual({ a: 1, list: [{ id: "x", ok: true }] });
  });

  it("keeps what's to be answered exactly as it is", () => {
    expect(compact({ color: "#fff", slides: [new Exact({ color: "#fff", loop: false })] })).toEqual({ slides: [{ color: "#fff", loop: false }] });
  });

  it("keeps zero and writes dates out", () => {
    expect(compact({ transposeSteps: 0, at: new Date("2027-01-01T00:00:00Z") })).toEqual({ transposeSteps: 0, at: "2027-01-01T00:00:00.000Z" });
  });
});
