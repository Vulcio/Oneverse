import type { ApiClient } from "@oneverse/core";
import { useBackgroundTasks } from "../background-tasks";

/** Finished background tasks said in toasts (issue #1098), in an app without the bell. */
export function TaskToasts({ api, open }: { api: ApiClient; open: (url: string) => void }) {
  useBackgroundTasks({ api, open });
  return null;
}
