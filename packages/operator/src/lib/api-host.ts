import type { ApiClient, FeatureKey } from "@oneverse/core";
import type { OperatorHost, PhoneSharing, ScreenBorrowing } from "../host";

/** The screens one may put a set on for a while (issues #480, #786); `all`: those showing it already too. */
export const screenBorrowing = (api: ApiClient, setId: string, all = false): ScreenBorrowing => ({
  list: () => api.listBorrowableScreens(setId, all),
  borrow: (screenId, hours, takeOver) => api.borrowScreen(screenId, { setlistId: setId, hours: hours as 1 | 3 | 6 | 12, takeOver }),
  giveBack: (screenId) => api.giveBackScreen(screenId),
});

/** The set shared to phones (issue #818). */
export const phoneSharing = (api: ApiClient, setId: string): PhoneSharing => ({
  load: () => api.getPhoneLink(setId),
  start: () => api.startPhoneLink(setId),
  setReadAhead: (readAhead) => api.updatePhoneLink(setId, { readAhead }),
  stop: () => api.stopPhoneLink(setId),
});

/**
 * What the console does through the API (issue #1025), the same in every app
 * that has it: the set's timers and messages, its quizzes, its screens and
 * their templates, and finding something to show. The app adds its live
 * connection. `onSetChanged`: something was added to the set or kept in it.
 */
export function operatorApiHost({ api, setId, features, onSetChanged }: { api: ApiClient; setId: string; features?: readonly FeatureKey[]; onSetChanged: () => void }): Pick<OperatorHost, "presets" | "quizRuns" | "listScreens" | "screenLooks" | "borrowing" | "phones" | "finding" | "templates"> {
  return {
    presets: { load: () => api.getOperatorPresets(setId), save: (data) => api.saveOperatorPresets(setId, data) },
    quizRuns: {
      load: () => api.listSetQuizRuns(setId),
      move: (runId, data) => api.moveQuizRun(runId, data),
      hide: (runId, data) => api.hideQuizWord(runId, data),
      clock: (runId, data) => api.quizRunClock(runId, data),
      joining: (runId, data) => api.quizRunJoining(runId, data),
      removePlayer: (runId, participantId) => api.removeQuizPlayer(runId, participantId),
    },
    listScreens: () => api.listScreens(setId),
    screenLooks: () => api.getSetScreenLooks(setId),
    borrowing: screenBorrowing(api, setId),
    phones: features?.includes("phones") ? phoneSharing(api, setId) : undefined,
    finding: {
      api,
      features,
      add: async (item) => {
        const set = await api.addSetlistItem(setId, item);
        onSetChanged();
        return set;
      },
      keep: async (itemId) => {
        await api.updateSetlistItem(setId, itemId, { unplanned: false });
        onSetChanged();
      },
    },
    templates: {
      list: (screenId) => api.listScreenTemplates(screenId, setId),
      set: async (screenId, change) => {
        await api.setScreenTemplate(screenId, { ...change, setlistId: setId });
        onSetChanged();
      },
    },
  };
}
