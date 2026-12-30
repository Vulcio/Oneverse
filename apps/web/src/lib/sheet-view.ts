import type { SheetChoice } from "@oneverse/core";
import { useRouteContext } from "@tanstack/react-router";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { createOnScreen } from "#/lib/on-screen";

/** Whether the Sheet music view is open to this person (Admin > Features, `sheetMusic`), while it's being built. */
export function useSheetMusicOpen(): boolean {
  const { session } = useRouteContext({ from: "/_protected" });
  return !!session.features?.includes("sheetMusic");
}

/** The Sheet music view on the page (issue #1043): the bars row stays out of its way. */
export const { useRegister: useRegisterSheetView, useOnScreen: useSheetOnScreen } = createOnScreen();

/** A song's own choices: the voices shown (all when left out), its verse, and which file when it has several. */
interface SongSheetChoice {
  voices?: string[];
  /** One verse, or "sung": the one being sung, as the music plays. All of them when left out. */
  verse?: string;
  fileId?: string;
  /** How loud each voice plays, 0 to 1 (0: silent); as loud as the others when left out. */
  volumes?: Record<string, number>;
}

/** How this device's player reads sheet music: for their instrument in every song, and each song's voices and verse. */
interface SheetChoices {
  instrument?: SheetChoice["instrument"];
  staves?: SheetChoice["staves"];
  songs: Record<string, SongSheetChoice>;
}

/** The songs remembered: the ones changed last. */
const MOST_SONGS = 300;

const choices = createDeviceStore<SheetChoices>("songverse.sheetMusic", {
  fallback: { songs: {} },
  parse: (raw) => ({ songs: {}, ...(raw ? (JSON.parse(raw) as Partial<SheetChoices>) : null) }),
  format: (value) => JSON.stringify(value),
});

export const useSheetChoices = choices.use;
export const changeSheetChoices = (change: Omit<Partial<SheetChoices>, "songs">) => choices.set({ ...choices.get(), ...change });
export function changeSongSheet(songVersionId: string, change: SongSheetChoice) {
  const { [songVersionId]: before, ...others } = choices.get().songs;
  choices.set({ ...choices.get(), songs: Object.fromEntries([...Object.entries(others).slice(1 - MOST_SONGS), [songVersionId, { ...before, ...change }]]) });
}
