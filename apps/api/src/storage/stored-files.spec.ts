import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { backedUpKeysSql, isUsedSql, STORED_FILES, usedBytesSql } from "./stored-files.js";

/** Storage keys that aren't of a file: a waveform is the audio file's own, by its key. */
const NOT_FILES = ["AudioWaveform.storageKey"];

const schema = readFileSync(new URL("../../../../packages/db/prisma/schema.prisma", import.meta.url), "utf8");
const inDatabase = [...schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)].flatMap(([, table, fields]) => [...fields!.matchAll(/^\s+(\w*storageKey)\s+String/gim)].map(([, key]) => `${table}.${key}`));

describe("the kinds of stored file (issue #780)", () => {
  it("are all the storage keys the database has: a new one goes in STORED_FILES, for clean-up, backups and limits", () => {
    const listed = STORED_FILES.flatMap((kind) => kind.keys.map((key) => `${kind.table}.${key}`));
    expect(inDatabase.length).toBeGreaterThan(10);
    expect([...listed, ...NOT_FILES].sort()).toEqual([...inDatabase].sort());
  });

  it("are looked for, backed up and counted from that list", () => {
    const used = isUsedSql("abc");
    const backup = backedUpKeysSql().sql;
    const counted = usedBytesSql("team").sql;
    for (const kind of STORED_FILES) {
      expect(used.sql).toContain(`"${kind.table}"`);
      expect(backup.includes(`"${kind.table}"`)).toBe(!kind.notBackedUp);
      expect(counted.includes(`FROM "${kind.table}"`)).toBe(typeof kind.counts !== "string");
    }
    expect(used.values.every((value) => value === "abc")).toBe(true);
  });
});
