import { describe, expect, it } from "vite-plus/test";
import { majorOf, postgresTooOld } from "./postgres-version.js";

describe("the PostgreSQL server's version", () => {
  it("reads the major version", () => {
    expect(majorOf("180006")).toBe(18);
    expect(majorOf("190000")).toBe(19);
    expect(majorOf(undefined)).toBeNull();
  });

  it("refuses a server older than 19, and only that", () => {
    expect(postgresTooOld(18)).toContain("needs PostgreSQL 19 or newer, and this database's server is 18");
    expect(postgresTooOld(19)).toBeNull();
    expect(postgresTooOld(20)).toBeNull();
    expect(postgresTooOld(null)).toBeNull();
  });
});
