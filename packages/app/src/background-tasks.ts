import { notificationText, type ApiClient, type AppNotification, type BackgroundTask, type Messages } from "@oneverse/core";
import { toast } from "@oneverse/ui/components/toast";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

/** How often the server is asked while something runs, and while nothing does. */
const RUNNING_MS = 5_000;
const IDLE_MS = 60_000;
/** Toasts for tasks that ended together (while the page was away); the bell has them all. */
const TOASTS = 3;

/** A task as the bell shows it: the server's, or files this page is still sending. */
export type ShownTask = Omit<BackgroundTask, "step"> & { step: BackgroundTask["step"] | "sending" };

const startListeners = new Set<() => void>();

/** Something just started on the server (stems, an import…): the bell shows it at once. */
export function taskStarted(): void {
  for (const listener of startListeners) listener();
}

let pageTasks: readonly ShownTask[] = [];
const NONE: readonly ShownTask[] = [];
const pageListeners = new Set<() => void>();

/** Files this page is sending (they stop if it's closed), shown with the rest; null once they're sent. */
export function showPageTask(id: string, task: Omit<ShownTask, "id"> | null): void {
  pageTasks = [...(task ? [{ ...task, id }] : []), ...pageTasks.filter((one) => one.id !== id)];
  for (const listener of pageListeners) listener();
}

const subscribeToPage = (listener: () => void) => {
  pageListeners.add(listener);
  return () => void pageListeners.delete(listener);
};

/** Whether the page shown is the one `url` leads to. */
function isHere(url: string): boolean {
  const target = new URL(url, window.location.origin);
  const here = new URLSearchParams(window.location.search);
  return target.origin === window.location.origin && target.pathname === window.location.pathname && [...target.searchParams].every(([name, value]) => here.get(name) === value);
}

interface Options {
  api: ApiClient;
  /** Opens where a finished task leads: a path of Songverse's, or a whole address. */
  open: (url: string) => void;
  /** Live where the app can: told when one's notifications change. */
  watch?: (onChange: () => void) => () => void;
  /** Some are over, or read: the count changed. */
  onOver?: () => void;
}

/**
 * One's background tasks (issue #1098): those still going, asked for every
 * few seconds while there are some; and each that ends said in a toast, on
 * whatever page one is. Once per page: the bell's, or `TaskToasts` in an app
 * without a bell.
 */
export function useBackgroundTasks({ api, open, watch, onOver }: Options): ShownTask[] {
  const { i18n, t } = useTranslation();
  const [running, setRunning] = useState<BackgroundTask[]>([]);
  const ours = useSyncExternalStore(subscribeToPage, () => pageTasks, () => NONE);

  const read = (item: AppNotification) => void api.markMyNotificationsRead([item.id]).then(() => onOver?.(), () => {});
  const say = (item: AppNotification) => {
    const { title, body } = notificationText(item.kind, item.data, i18n.getResourceBundle(i18n.language, "translation") as Messages, i18n.language);
    const { url } = item;
    const here = !!url && isHere(url);
    toast[item.kind === "TASK_FAILED" ? "error" : "success"](title, {
      id: item.id,
      description: body,
      timeout: 12_000,
      action: url && !here ? { label: t("notifications.tasks.openOne"), onClick: () => (toast.dismiss(item.id), read(item), open(url)) } : undefined,
    });
    // Said on its own page: nothing left to open.
    if (here) read(item);
  };
  // The latest, for the timers and listeners below, which stay.
  const latest = useRef({ say, onOver });
  useEffect(() => {
    latest.current = { say, onOver };
  });

  const check = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const tasks = await api.getMyTasks().catch(() => null);
    if (!tasks) return;
    setRunning(tasks.running);
    if (tasks.over.length === 0) return;
    // Another tab may be saying them: only those this one took.
    const { ids } = await api.toastMyTasks(tasks.over.map((item) => item.id)).catch(() => ({ ids: [] as string[] }));
    for (const item of tasks.over.filter((one) => ids.includes(one.id)).slice(-TOASTS)) latest.current.say(item);
    latest.current.onOver?.();
  }, [api]);

  const going = running.length > 0;
  useEffect(() => {
    const ask = () => void check();
    const timer = setInterval(ask, going ? RUNNING_MS : IDLE_MS);
    return () => clearInterval(timer);
  }, [check, going]);
  useEffect(() => {
    const ask = () => void check();
    ask();
    document.addEventListener("visibilitychange", ask);
    startListeners.add(ask);
    const unwatch = watch?.(ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      startListeners.delete(ask);
      unwatch?.();
    };
  }, [check, watch]);

  // The server counts what it has of files still being sent: this page knows how many there are.
  return [...ours, ...running.filter((task) => !ours.some((one) => one.id === task.id))];
}
