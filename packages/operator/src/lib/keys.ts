import type { ScreenSwitchableLayer } from "@oneverse/core";
import { slidesInOrder } from "@oneverse/core";
import { useEffect, useRef } from "react";
import type { OperatorMoves } from "./moves";

/** The operator's keys (issue #277), as the page lists them: `screens.operator.keys.<id>`. */
export const OPERATOR_KEYS = [
  { id: "next", keys: ["→", "↓", "Page Down"] },
  { id: "previous", keys: ["←", "↑", "Page Up"] },
  { id: "present", keys: ["Enter"] },
  { id: "firstLast", keys: ["Home", "End"] },
  { id: "section", keys: ["1", "…", "9"] },
  { id: "black", keys: ["B", "."] },
  { id: "stop", keys: ["S"] },
  { id: "words", keys: ["W"] },
  { id: "background", keys: ["G"] },
  { id: "video", keys: ["V"] },
  { id: "overlays", keys: ["O"] },
  { id: "masks", keys: ["M"] },
  { id: "clearLayer", keys: ["Shift"] },
  { id: "title", keys: ["T"] },
  { id: "clearLayers", keys: ["C"] },
] as const;

/** The letters that switch a layer (issue #280), on every screen; with Shift, they clear it until the next slide. */
const LAYER_KEYS: Record<string, ScreenSwitchableLayer> = { w: "content", g: "media", v: "video", o: "overlays", m: "masks" };

/**
 * The keyboard, on the whole page (issue #277): the arrows move the slides on
 * the screens - past a song's last into the next song, before its first into
 * the previous one's last - Enter puts up the song looked at (or sends the
 * slide checked first), and letters black the screens, stop presenting and
 * switch the layers; a digit goes to that section of the song (issue #358).
 * Not while typing; ahead of the tabs' own arrow keys.
 */
export function useOperatorKeys({ moves, itemId, enabled }: { moves: OperatorMoves; itemId: string | null; enabled: boolean }) {
  const handle = useRef<(event: KeyboardEvent) => void>(() => undefined);
  handle.current = (event) => {
    const target = event.target as HTMLElement | null;
    if (event.ctrlKey || event.metaKey || event.altKey || target?.closest("input, textarea, select, [contenteditable=true], [aria-roledescription=sortable], [role=dialog]")) return;
    const { items } = moves;
    const presenting = moves.now();
    const looked = items.find((one) => one.itemId === itemId);
    const shown = items.find((one) => one.itemId === presenting?.itemId);
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const action: Record<string, () => void> = {
      ArrowRight: moves.on,
      ArrowDown: moves.on,
      PageDown: moves.on,
      ArrowLeft: moves.back,
      ArrowUp: moves.back,
      PageUp: moves.back,
      Enter: () => {
        if (moves.picked) moves.on();
        else if (looked?.slides.length && presenting?.itemId !== looked.itemId) moves.put({ itemId: looked.itemId, slide: 0 });
      },
      Escape: moves.drop,
      Home: () => shown && moves.put({ itemId: shown.itemId, slide: 0 }),
      End: () => shown?.slides.length && moves.put({ itemId: shown.itemId, slide: slidesInOrder(shown.slides) - 1 }),
      b: moves.black,
      ".": moves.black,
      s: moves.stop,
      t: moves.toggleTitle,
      c: moves.resetLayers,
    };
    // A digit: that section of the song on the screens, else of the one looked at (issue #358).
    if (/^[1-9]$/.test(key)) {
      const song = shown ?? looked;
      const section = song?.sections[Number(key) - 1];
      if (song && section) action[key] = () => moves.press({ itemId: song.itemId, slide: section.slide });
    }
    const layer = LAYER_KEYS[key];
    if (layer) action[key] = event.shiftKey ? () => moves.send({ layers: { clear: [layer] } }) : () => moves.toggleLayer(layer);
    const run = action[key];
    // A focused button or link keeps its own Enter; Escape is only the slide checked first's.
    if (!run || (key === "Enter" && target?.closest("button, a")) || (key === "Escape" && !moves.picked)) return;
    // The slides' keys need the screens; the layers are the stage's, anyone running it may switch them.
    if (!layer && !["t", "c", "Escape"].includes(key) && !moves.canPresent) return;
    event.preventDefault();
    event.stopPropagation();
    run();
  };
  useEffect(() => {
    if (!enabled) return;
    const listen = (event: KeyboardEvent) => handle.current(event);
    // Captured: before a focused tab takes the arrows as its own.
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, [enabled]);
}
