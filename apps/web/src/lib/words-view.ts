import { createOnScreen } from "#/lib/on-screen";

/**
 * The Words view on the page (issue #416), for the Display panel: its Words
 * section shows while one is on screen, as the Grid section does for a grid.
 */
export const { useRegister: useRegisterWordsView, useOnScreen: useWordsOnScreen } = createOnScreen();
