import { useEffect, useSyncExternalStore } from "react";

/** Whether a kind of view is on the page, for what's around it (the Display panel's sections, the bars row): counted while it's mounted. */
export function createOnScreen() {
  let shown = 0;
  const listeners = new Set<() => void>();
  const changed = (by: number) => {
    shown += by;
    for (const listener of listeners) listener();
  };
  return {
    /** Counts this view as on screen while it's mounted. */
    useRegister() {
      useEffect(() => {
        changed(1);
        return () => changed(-1);
      }, []);
    },
    /** Whether one is on screen. */
    useOnScreen(): boolean {
      return useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => shown > 0,
        () => false,
      );
    },
  };
}
