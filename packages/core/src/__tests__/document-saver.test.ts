import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { DocumentSaver, mergeParts, type SaveState } from "../index.js";

interface Doc {
  revision: number;
  parts: { id: string; text: string }[];
}
const doc = (revision: number, parts: Record<string, string>): Doc => ({ revision, parts: Object.entries(parts).map(([id, text]) => ({ id, text })) });
const texts = (document: Doc | null) => Object.fromEntries((document?.parts ?? []).map((part) => [part.id, part.text]));

/** A server with one document, and a saver at work on it. */
function setUp() {
  const server = { document: doc(1, { a: "a", b: "b" }), fails: [] as unknown[], sent: 0, losesAnswer: false };
  const states: SaveState[] = [];
  const errors: unknown[] = [];
  const clashes: string[][] = [];
  let shown: Doc | null = null;
  const saver = new DocumentSaver<Doc, { document: Doc }>({
    send: async (document) => {
      server.sent += 1;
      const failure = server.fails.shift();
      if (failure) throw failure;
      if (document.revision !== server.document.revision) throw "changed";
      server.document = { ...document, revision: document.revision + 1 };
      if (server.losesAnswer) {
        server.losesAnswer = false;
        throw "network";
      }
      return { document: server.document };
    },
    read: async () => ({ document: server.document }),
    merge: (sides, choice) => {
      const { parts, clashes: both } = mergeParts({ base: sides.base.parts, mine: sides.mine.parts, theirs: sides.theirs.parts, sent: sides.sent?.parts }, choice, (part) => ({ ...part, id: `${part.id}2` }));
      return { document: { ...sides.theirs, parts }, clashes: both, whole: false };
    },
    failure: (error) => (error === "changed" ? "changed" : error === "refused" ? "refused" : "later"),
    onState: (state) => states.push(state),
    onDocument: (document) => {
      shown = document;
    },
    onClash: (clash) => clashes.push(clash.clashes),
    onError: (error) => errors.push(error),
  });
  saver.open(server.document);
  const change = (parts: Record<string, string>) => saver.change({ ...saver.document!, parts: doc(0, { ...texts(saver.document), ...parts }).parts });
  /** Someone else's save. */
  const theirs = (parts: Record<string, string>) => {
    server.document = doc(server.document.revision + 1, { ...texts(server.document), ...parts });
  };
  return { server, saver, states, errors, clashes, change, theirs, shown: () => shown };
}

describe("saving a document as it's changed (issue #776)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves a moment after the last change, once", async () => {
    const { server, saver, states, change } = setUp();
    change({ a: "1" });
    await vi.advanceTimersByTimeAsync(400);
    change({ a: "2" });
    await vi.advanceTimersByTimeAsync(400);
    expect(server.sent).toBe(0);
    await vi.advanceTimersByTimeAsync(300);
    expect([server.sent, texts(server.document).a, saver.isSaved, states]).toEqual([1, "2", true, ["saving", "saved"]]);
  });

  it("keeps a change whose save failed, and tries again with longer and longer pauses", async () => {
    const { server, saver, states, errors, change } = setUp();
    server.fails = ["network", "network"];
    change({ a: "1" });
    await vi.advanceTimersByTimeAsync(700);
    expect([server.sent, saver.isSaved, states.at(-1), errors]).toEqual([1, false, "unsaved", ["network"]]);
    await vi.advanceTimersByTimeAsync(2000);
    expect([server.sent, errors.length]).toEqual([2, 1]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(server.sent).toBe(2);
    await vi.advanceTimersByTimeAsync(1100);
    expect([server.sent, texts(server.document).a, states.at(-1)]).toEqual([3, "1", "saved"]);
  });

  it("doesn't send again what's refused as it is, until it's changed", async () => {
    const { server, saver, change } = setUp();
    server.fails = ["refused"];
    change({ a: "1" });
    await vi.advanceTimersByTimeAsync(600_000);
    expect([server.sent, saver.isSaved]).toEqual([1, false]);
    change({ a: "2" });
    await vi.advanceTimersByTimeAsync(700);
    expect([texts(server.document).a, saver.isSaved]).toEqual(["2", true]);
  });

  it("puts someone else's changes and these together", async () => {
    const { server, saver, clashes, shown, change, theirs } = setUp();
    theirs({ b: "theirs" });
    change({ a: "mine" });
    await vi.advanceTimersByTimeAsync(700);
    expect([texts(server.document), texts(shown()), clashes, saver.isSaved]).toEqual([{ a: "mine", b: "theirs" }, { a: "mine", b: "theirs" }, [], true]);
  });

  it("asks about what both changed, and sends nothing until it's answered", async () => {
    const { server, saver, states, clashes, change, theirs } = setUp();
    theirs({ a: "theirs" });
    change({ a: "mine" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect([server.sent, clashes, states.at(-1), texts(server.document).a]).toEqual([1, [["a"]], "clash", "theirs"]);
    saver.resolve("both");
    await vi.advanceTimersByTimeAsync(0);
    expect([texts(server.document), saver.isSaved]).toEqual([{ a: "theirs", a2: "mine", b: "b" }, true]);
  });

  it("isn't in conflict with its own save, when only the answer was lost", async () => {
    const { server, saver, clashes, change } = setUp();
    server.losesAnswer = true;
    change({ a: "1" });
    await vi.advanceTimersByTimeAsync(700);
    change({ a: "2" });
    await vi.advanceTimersByTimeAsync(700);
    expect([clashes, texts(server.document).a, saver.isSaved]).toEqual([[], "2", true]);
  });

  it("still saves what's left when its editor closes, keeping both of a clash", async () => {
    const { server, saver, change, theirs } = setUp();
    theirs({ a: "theirs" });
    server.fails = ["network"];
    change({ a: "mine" });
    saver.leave();
    await vi.advanceTimersByTimeAsync(2100);
    expect(texts(server.document)).toEqual({ a: "theirs", a2: "mine", b: "b" });
  });

  it("saves nothing more once stopped, and at once when asked", async () => {
    const { server, saver, change } = setUp();
    change({ a: "1" });
    expect(await saver.flush()).toBe(true);
    expect(texts(server.document).a).toBe("1");
    change({ a: "2" });
    saver.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([server.sent, texts(server.document).a]).toEqual([1, "1"]);
  });
});
