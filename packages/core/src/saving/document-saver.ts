import type { ClashChoice, Merged, MergeSides } from "./merge.js";

/** How long after the last change a save goes out. */
const SAVE_AFTER_MS = 600;
/** How long after a save that failed it's tried again: longer each time, up to the last. */
const RETRY_AFTER_MS = [2000, 4000, 8000, 15000, 30000];
/** How many times a save is tried again once its editor is closed. */
const TRIES_ONCE_LEFT = 10;

/**
 * - saved: everything is.
 * - saving: changes are on their way, or go in a moment.
 * - unsaved: the last try failed; tried again in a while, or with the next change.
 * - clash: someone else changed the same parts, and which to keep is asked.
 */
export type SaveState = "saved" | "saving" | "unsaved" | "clash";

interface Versioned {
  revision: number;
}

/** What someone else saved while it was edited here, now part of the document. */
export interface MergedIn<D> {
  base: D;
  theirs: D;
  /** Whether what to keep was asked. */
  asked: boolean;
}

export interface DocumentSaverOptions<D extends Versioned, S extends { document: D }> {
  /** Saves the document, from the revision it holds. */
  send: (document: D) => Promise<S>;
  /** The document as it's saved now. */
  read: () => Promise<S>;
  merge: (sides: MergeSides<D>, choice?: ClashChoice) => Merged<D>;
  /** Why a save failed: someone saved since ("changed"), it'll be refused again as it is ("refused"), or it may work later. */
  failure: (error: unknown) => "changed" | "refused" | "later";
  onState: (state: SaveState) => void;
  /** The document to show, after a save or once someone else's changes are in it, with the rest of the answer. */
  onDocument: (document: D, answer: S, merged: MergedIn<D> | null) => void;
  /** Parts both changed: what to keep is given to `resolve()`. */
  onClash: (clash: Merged<D>, theirs: S) => void;
  /** A save failed, said once until one works. */
  onError: (error: unknown) => void;
}

/**
 * Saves a document as it's changed (issue #776), a moment after the last
 * change and one save at a time. A save that fails keeps the changes and is
 * tried again; one refused because someone else saved meanwhile puts their
 * changes and these together, asking only about the parts both changed.
 */
export class DocumentSaver<D extends Versioned, S extends { document: D }> {
  private base: D | null = null;
  private latest: D | null = null;
  /** Sent, and no answer came: it may be saved or not. */
  private unheard: D | null = null;
  private clash: S | null = null;
  private changed = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private left = false;
  private stopped = false;
  private state: SaveState = "saved";

  constructor(private readonly options: DocumentSaverOptions<D, S>) {}

  /** The document as last changed here. */
  get document(): D | null {
    return this.latest;
  }

  /** Whether nothing is left to save: everything is, or what wasn't was let go (`stop()`). */
  get isSaved(): boolean {
    return this.state === "saved" || this.stopped;
  }

  /** The document as it was read: what's changed from here on is saved. */
  open(document: D): void {
    this.clear();
    this.base = this.latest = document;
    this.unheard = this.clash = null;
    this.changed = false;
    this.failures = 0;
    this.setState("saved");
  }

  change(document: D): void {
    this.latest = document;
    this.changed = true;
    if (this.state === "clash") return;
    this.setState(this.failures > 0 ? "unsaved" : "saving");
    this.after(SAVE_AFTER_MS);
  }

  /** Saves now what isn't yet. Whether everything is saved. */
  async flush(): Promise<boolean> {
    this.clear();
    if (this.running) await this.running;
    if (this.changed && !this.clash) await this.run();
    return this.isSaved;
  }

  /** What to keep of the parts both changed. */
  resolve(choice: ClashChoice): void {
    const theirs = this.clash;
    if (!theirs) return;
    this.clash = null;
    this.take(theirs, choice);
    this.setState("saving");
    void this.run();
  }

  /** Its editor was closed: what isn't saved yet still goes, and nobody is there to ask, so both are kept of a clash. */
  leave(): void {
    this.left = true;
    if (this.clash) this.resolve("both");
    else void this.flush();
  }

  /** Nothing more is saved. */
  stop(): void {
    this.stopped = true;
    this.clear();
  }

  private run(): Promise<void> {
    this.running ??= this.save().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async save(): Promise<void> {
    while (this.changed && this.latest && !this.stopped) {
      this.clear();
      const sent = this.latest;
      this.changed = false;
      // Tried again after a failure, it says "Not saved" until it is.
      if (this.failures === 0) this.setState("saving");
      try {
        const answer = await this.options.send(sent);
        this.saved(answer);
      } catch (error) {
        this.changed = true;
        const why = this.options.failure(error);
        if (why === "changed") {
          if (!(await this.putTogether())) return;
        } else {
          if (why === "later") this.unheard = sent;
          this.failed(error, why === "later");
          return;
        }
      }
    }
  }

  private saved(answer: S): void {
    this.base = answer.document;
    this.unheard = null;
    this.failures = 0;
    // Changed while it was saving: the next save goes from the revision just saved.
    this.latest = this.changed ? { ...this.latest!, revision: answer.document.revision } : answer.document;
    this.setState(this.changed ? "saving" : "saved");
    if (!this.left && !this.stopped) this.options.onDocument(this.latest, answer, null);
  }

  /** What someone else saved and what's changed here, together. False when it can't be yet: not read, or it's asked. */
  private async putTogether(): Promise<boolean> {
    let theirs: S;
    try {
      theirs = await this.options.read();
    } catch (error) {
      this.failed(error, this.options.failure(error) !== "refused");
      return false;
    }
    if (this.stopped) return false;
    const merged = this.options.merge(this.sides(theirs));
    if (merged.clashes.length === 0 && !merged.whole) this.take(theirs);
    else if (this.left) this.take(theirs, "both");
    else {
      this.clash = theirs;
      this.setState("clash");
      this.options.onClash(merged, theirs);
      return false;
    }
    return true;
  }

  private sides(theirs: S): MergeSides<D> {
    return { base: this.base!, mine: this.latest!, theirs: theirs.document, sent: this.unheard };
  }

  private take(theirs: S, choice?: ClashChoice): void {
    const { document } = this.options.merge(this.sides(theirs), choice);
    const merged = { base: this.base!, theirs: theirs.document, asked: choice !== undefined };
    this.latest = document;
    this.base = theirs.document;
    this.unheard = null;
    this.changed = true;
    if (!this.left) this.options.onDocument(document, theirs, merged);
  }

  private failed(error: unknown, again: boolean): void {
    this.setState("unsaved");
    if (this.failures === 0 && !this.left && !this.stopped) this.options.onError(error);
    this.failures += 1;
    if (!again || (this.left && this.failures > TRIES_ONCE_LEFT)) return;
    this.after(RETRY_AFTER_MS[Math.min(this.failures, RETRY_AFTER_MS.length) - 1]!);
  }

  private after(ms: number): void {
    this.clear();
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.run(), ms);
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private setState(state: SaveState): void {
    if (state === this.state) return;
    this.state = state;
    if (!this.left && !this.stopped) this.options.onState(state);
  }
}
