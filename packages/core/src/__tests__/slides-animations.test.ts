import { describe, expect, it } from "vite-plus/test";
import { deckPressables, deckPressPlayed, deckSlideFace, copyDeckSlide, deckAddAnimation, deckChangeAnimation, deckCountText, deckWithEffect, deckMoveAnimation, deckNewAnimation, deckRemoveAnimation, deckTidyAnimations, DeckAnimationSchema, deckBuildStates, deckSlideBuild, deckSlides, emptyDeckDocument, newDeckSlide, readDeckDocument, type DeckAnimationInput, type DeckSlide } from "../index.js";

const box = (id: string, extra: Record<string, unknown> = {}) => ({ id, kind: "shape", shape: "rect", x: 100, y: 100, w: 200, h: 100, ...extra });
const text = (id: string, paragraphs: string[]) => ({ id, kind: "text", x: 0, y: 0, w: 800, h: 400, paragraphs: paragraphs.map((words) => ({ runs: [{ text: words }] })) });
const animation = (id: string, fields: Partial<DeckAnimationInput>) => DeckAnimationSchema.parse({ id, target: "el_a", kind: "entrance", effect: "fade", ...fields });

function slide(elements: unknown[], animations: DeckAnimationInput[]): DeckSlide {
  return newDeckSlide({ elements: elements as DeckSlide["elements"], animations: animations.map((one) => DeckAnimationSchema.parse(one)) });
}
const shape = (build: ReturnType<typeof deckSlideBuild>) => build.scheduled.map((one) => `${one.animation.id}${one.paragraph === undefined ? "" : `#${one.paragraph}`} s${one.step} ${one.at}-${one.end}`);

describe("a slide's animations (issue #652)", () => {
  it("cuts a slide into steps at its clicks, with and after placed in time", () => {
    const one = slide(
      [box("el_a"), box("el_b"), box("el_c")],
      [
        animation("anm_auto", { start: "after", duration: 1 }),
        animation("anm_one", { target: "el_b", start: "click", duration: 0.5 }),
        animation("anm_with", { target: "el_c", start: "with", delay: 0.25, duration: 1 }),
        animation("anm_after", { target: "el_a", kind: "exit", effect: "fade", start: "after", duration: 0.5 }),
        animation("anm_two", { target: "el_c", kind: "emphasis", effect: "pulse", start: "click" }),
      ],
    );
    const build = deckSlideBuild(one);
    expect(build.steps).toBe(3);
    expect(shape(build)).toEqual(["anm_auto s0 0-1", "anm_one s1 0-0.5", "anm_with s1 0.25-1.25", "anm_after s1 1.25-1.75", "anm_two s2 0-0.5"]);
  });

  it("plays what waits for something to be pressed out of its steps, each press the next one's turn (issue #832)", () => {
    const one = slide(
      [box("el_a"), box("el_b"), box("el_c")],
      [
        animation("anm_open", { target: "el_b", press: "el_a" }),
        animation("anm_with", { target: "el_a", kind: "path", effect: "line", to: [50, 0], start: "with" }),
        animation("anm_step", { target: "el_c" }),
        animation("anm_shut", { target: "el_b", kind: "exit", press: "el_a" }),
      ],
    );
    const build = deckSlideBuild(one);
    expect(build.steps).toBe(2);
    expect(deckPressables(build)).toEqual(["el_a"]);
    const press = (...steps: number[]) => steps.map((step) => ({ on: "el_a", step }));
    const at = (step: number, pressed: { on: string; step: number }[]) => ["el_a", "el_b", "el_c"].map((id) => { const state = deckBuildStates(build, step, true, pressed).get(id)!; return `${state.shown ? "on" : "off"}${state.dx}`; }).join(" ");
    expect(at(0, [])).toBe("on0 off0 off0");
    expect(at(0, press(0))).toBe("on50 on0 off0");
    expect(at(1, press(0))).toBe("on50 on0 on0");
    expect(at(1, press(0, 1))).toBe("on50 off0 on0");
    // From the first again, no farther than the first time; and what was pressed at a later step isn't yet.
    expect(at(1, press(0, 1, 1))).toBe("on50 on0 on0");
    expect(at(0, press(0, 1))).toBe("on50 on0 off0");
    const played = deckPressPlayed(build, 0, press(0));
    expect(played.plays.map((play) => play.animation.id)).toEqual(["anm_open", "anm_with"]);
    expect(played.states.get("el_b")!.shown).toBe(false);
    // Copied, it follows the copy; what it waited for gone, it's a step again.
    const copy = copyDeckSlide(one);
    expect(copy.animations![0]!.press).toBe(copy.elements[0]!.id);
    const without = deckTidyAnimations({ ...one, elements: one.elements.filter((element) => element.id !== "el_a") });
    expect(deckSlideBuild(without).steps).toBe(4);
    expect(without.animations![0]).not.toHaveProperty("press");
    expect(deckSlideFace(one)).toBe(1);
  });

  it("says what's shown at each step, before and after it plays", () => {
    const one = slide(
      [box("el_a"), box("el_b")],
      [animation("anm_in", { target: "el_b" }), animation("anm_out", { target: "el_a", kind: "exit", effect: "fly", start: "click" }), animation("anm_move", { target: "el_b", kind: "path", effect: "line", to: [50, -20], start: "click" })],
    );
    const build = deckSlideBuild(one);
    const shown = (step: number, played: boolean) => {
      const states = deckBuildStates(build, step, played);
      return `a:${states.get("el_a")!.shown} b:${states.get("el_b")!.shown} moved:${states.get("el_b")!.dx},${states.get("el_b")!.dy}`;
    };
    expect(shown(0, true)).toBe("a:true b:false moved:0,0");
    expect(shown(1, false)).toBe("a:true b:false moved:0,0");
    expect(shown(1, true)).toBe("a:true b:true moved:0,0");
    expect(shown(2, true)).toBe("a:false b:true moved:0,0");
    expect(shown(3, true)).toBe("a:false b:true moved:50,-20");
  });

  it("animates a text box by paragraph, empty ones skipped, each its own click", () => {
    const one = slide([text("el_a", ["One", "", "Two", "Three"])], [animation("anm_list", { byParagraph: true })]);
    const build = deckSlideBuild(one);
    expect(shape(build)).toEqual(["anm_list#0 s1 0-0.5", "anm_list#2 s2 0-0.5", "anm_list#3 s3 0-0.5"]);
    expect([...deckBuildStates(build, 2, true)].map(([key, state]) => `${key}:${state.shown}`)).toEqual(["el_a#0:true", "el_a#2:true", "el_a#3:false"]);
    // Started with the one before: each paragraph after the one before it, all in the same step.
    const after = deckSlideBuild(slide([text("el_a", ["One", "Two"])], [animation("anm_list", { byParagraph: true, start: "with" })]));
    expect(shape(after)).toEqual(["anm_list#0 s0 0-0.5", "anm_list#1 s0 0.5-1"]);
  });

  it("moves a group as one, about its middle, and skips a target the slide no longer has", () => {
    const one = slide([box("el_a", { group: "grp_g", x: 0, y: 0, w: 100, h: 100 }), box("el_b", { group: "grp_g", x: 300, y: 100, w: 100, h: 100 })], [animation("anm_g", { target: "grp_g", kind: "emphasis", effect: "spin" }), animation("anm_gone", { target: "el_gone" })]);
    const build = deckSlideBuild(one);
    expect(build.scheduled).toHaveLength(1);
    expect(build.scheduled[0]).toMatchObject({ elements: ["el_a", "el_b"], box: { x: 0, y: 0, w: 400, h: 200 } });
  });

  it("is a screen slide a step, and refuses an effect of another kind", () => {
    const document = { ...emptyDeckDocument(), slides: [newDeckSlide(), slide([box("el_a")], [animation("anm_one", {}), animation("anm_two", { kind: "exit", effect: "fade" })]), newDeckSlide({ hidden: true })] };
    const read = readDeckDocument(JSON.parse(JSON.stringify(document)));
    expect(deckSlides(read).map((one) => `${one.passIndex}.${one.part}${one.deck?.step === undefined ? "" : `/${one.deck.step}`}`)).toEqual(["0.0", "1.0/0", "1.1/1", "1.2/2"]);
    expect(DeckAnimationSchema.safeParse({ id: "anm_x", target: "el_a", kind: "entrance", effect: "spin" }).success).toBe(false);
    expect(() => readDeckDocument({ ...document, slides: [slide([box("el_a")], [animation("anm_x", {}), animation("anm_x", {})])] })).toThrow(/anm_x is used twice/);
  });

  it("copies a slide's animations with its elements' new ids", () => {
    const one = slide([box("el_a"), box("el_b", { group: "grp_g" })], [animation("anm_a", {}), animation("anm_g", { target: "grp_g" })]);
    const copy = copyDeckSlide(one);
    expect(copy.animations![0]!.target).toBe(copy.elements[0]!.id);
    expect(copy.animations![0]!.id).not.toBe("anm_a");
    expect(copy.animations![1]!.target).toBe("grp_g");
  });
});

describe("livelier motion (issue #862)", () => {
  it("a loop holds nothing up, and shows and hides nothing", () => {
    const one = slide(
      [box("el_a"), box("el_b")],
      [
        animation("anm_in", { duration: 1 }),
        animation("anm_loop", { kind: "loop", effect: "float", start: "with", duration: 6 }),
        animation("anm_still", { target: "el_b", kind: "loop", effect: "sway", start: "with", duration: 6 }),
        animation("anm_next", { target: "el_b", kind: "emphasis", effect: "grow", start: "after" }),
      ],
    );
    const build = deckSlideBuild(one);
    expect(build.steps).toBe(2);
    expect(shape(build)).toEqual(["anm_in s1 0-1", "anm_loop s1 0-6", "anm_still s1 0-6", "anm_next s1 1-1.5"]);
    expect(deckBuildStates(build, 0, true).get("el_a")!.shown).toBe(false);
    expect(deckBuildStates(build, 1, true).get("el_a")).toEqual({ shown: true, dx: 0, dy: 0, scale: 1, rotate: 0 });
  });

  it("a loop added goes from when its target is there", () => {
    const one = slide([box("el_a"), box("el_b")], [animation("anm_a", {}), animation("anm_b", { target: "el_b", kind: "exit" })]);
    const loop = (target: string) => deckNewAnimation(target, "loop", "drift");
    expect(deckAddAnimation(one, loop("el_a")).animations!.map((x) => `${x.kind} ${x.start}`)).toEqual(["entrance click", "loop with", "exit click"]);
    expect(deckAddAnimation(one, loop("el_b")).animations!.map((x) => x.kind)).toEqual(["loop", "entrance", "exit"]);
  });

  it("changing its effect keeps what the new one has a use for", () => {
    const flying = animation("anm_a", { effect: "fly", direction: "left", bounce: true });
    expect(deckWithEffect(flying, "zoom")).toEqual({ ...animation("anm_a", { effect: "zoom" }), bounce: true });
    expect(deckWithEffect(flying, "count")).toEqual(animation("anm_a", { effect: "count", duration: 1.6 }));
    expect(deckWithEffect({ ...flying, duration: 2 }, "fade")).toEqual(animation("anm_a", { effect: "fade", duration: 2 }));
  });

  it("counts up to a text's numbers, written the same way", () => {
    expect(deckCountText("1,250 songs", 0)).toBe("0 songs");
    expect(deckCountText("12,500 songs", 0.5)).toBe("6,250 songs");
    expect(deckCountText("1 250 000 €", 0.5)).toBe("625 000 €");
    expect(deckCountText("4.5 of 5", 0.5)).toBe("2.3 of 3");
    expect(deckCountText("1.250,50 €", 0.5)).toBe("625,25 €");
    expect(deckCountText("2026", 0.5)).toBe("1013");
    expect(deckCountText("0", 0.5, 10)).toBe("5");
    expect(deckCountText("1,250 songs", 1)).toBe("1,250 songs");
  });
});

describe("editing a slide's animations (issue #652)", () => {
  it("adds, changes, moves and removes them, and drops those of elements that went", () => {
    let one = slide([box("el_a"), box("el_b")], []);
    const a = deckNewAnimation("el_a", "entrance", "fade");
    const b = deckNewAnimation("el_b", "path", "line");
    expect(a).toMatchObject({ start: "click", duration: 0.5, delay: 0 });
    expect(b.to).toEqual([200, 0]);
    one = deckAddAnimation(deckAddAnimation(one, a), b);
    one = deckMoveAnimation(one, b.id, a.id);
    expect(one.animations!.map((x) => x.target)).toEqual(["el_b", "el_a"]);
    one = deckChangeAnimation(one, a.id, (x) => ({ ...x, start: "after" }));
    expect(one.animations![1]!.start).toBe("after");
    one = deckTidyAnimations({ ...one, elements: one.elements.filter((element) => element.id !== "el_b") });
    expect(one.animations!.map((x) => x.id)).toEqual([a.id]);
    one = deckRemoveAnimation(one, a.id);
    expect("animations" in one).toBe(false);
  });
});
