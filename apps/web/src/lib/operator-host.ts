import type { OperatorHost, OperatorLive, ScreenBorrowing } from "@oneverse/operator/host";
import { holdScreens, leadSync, presentScreens, sendStage, takeScreens, useSync, pointScreens } from "#/lib/sync-client";
import { useSidePanelRoom } from "#/lib/side-panel";
import { apiClient } from "#/lib/api-client";

/** The screens one may put a set on for a while (issues #480, #786); `all`: those showing it already too. */
export const screenBorrowing = (setId: string, all = false): ScreenBorrowing => ({
  list: () => apiClient.listBorrowableScreens(setId, all),
  borrow: (screenId, hours, takeOver) => apiClient.borrowScreen(screenId, { setlistId: setId, hours: hours as 1 | 3 | 6 | 12, takeOver }),
  giveBack: (screenId) => apiClient.giveBackScreen(screenId),
});

const hosts = new Map<string, OperatorHost>();

/**
 * Songverse's sync client as the operator's host (issue #305), for a set:
 * the console on /sets/$id/operate, and the present controls at the bottom
 * of Live. One per set, so it's the same between renders.
 */
export function songverseOperatorHost(setId: string): OperatorHost {
  let host = hosts.get(setId);
  if (!host) {
    host = {
      useLive: (): OperatorLive => {
        const sync = useSync();
        return { ...sync, ready: sync.setId === setId && sync.status === "on" };
      },
      present: presentScreens,
      hold: holdScreens,
      point: pointScreens,
      takeScreens,
      sendStage,
      lead: leadSync,
      usePanelRoom: useSidePanelRoom,
      presets: { load: () => apiClient.getOperatorPresets(setId), save: (data) => apiClient.saveOperatorPresets(setId, data) },
      quizRuns: { load: () => apiClient.listSetQuizRuns(setId), move: (runId, data) => apiClient.moveQuizRun(runId, data), hide: (runId, data) => apiClient.hideQuizWord(runId, data), clock: (runId, data) => apiClient.quizRunClock(runId, data), joining: (runId, data) => apiClient.quizRunJoining(runId, data), removePlayer: (runId, participantId) => apiClient.removeQuizPlayer(runId, participantId) },
      listScreens: () => apiClient.listScreens(setId),
      screenLooks: () => apiClient.getSetScreenLooks(setId),
      borrowing: screenBorrowing(setId),
    };
    hosts.set(setId, host);
  }
  return host;
}
