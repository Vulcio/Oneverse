import type { ShownTask } from "@oneverse/app/background-tasks";
import { LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

/** What's still going on the server (issue #1098), at the top of the bell's list: each opens where it's followed. */
export function RunningTasks({ tasks, onOpen }: { tasks: ShownTask[]; onOpen: (url: string) => void }) {
  const { t } = useTranslation();
  if (tasks.length === 0) return null;
  return (
    <section className="border-b" aria-label={t("notifications.tasks.title")} data-testid="running-tasks">
      <h3 className="px-3 pt-2 text-xs font-medium text-muted-foreground">{t("notifications.tasks.title")}</h3>
      <ul className="max-h-60 overflow-y-auto pb-1">
        {tasks.map((task) => {
          const { done, total, url } = task;
          const counted = done !== null && !!total;
          const step = task.step === "sending" ? t("notifications.tasks.sending", { done: done ?? 0, total: total ?? 0 }) : task.step === "working" && counted ? t("notifications.tasks.of", { done, total }) : t(`notifications.tasks.${task.step}`);
          return (
            <li key={task.id} data-testid="running-task" data-task={task.kind} data-step={task.step}>
              <button type="button" className="flex w-full gap-2 px-3 py-2 text-left enabled:hover:bg-muted" disabled={!url} onClick={() => url && onOpen(url)}>
                <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{t(`notifications.tasks.kinds.${task.kind}.running`)}</span>
                  {task.subject ? <span className="block truncate text-xs text-muted-foreground">{task.subject}</span> : null}
                  <span className="block text-xs text-muted-foreground">{step}</span>
                  {counted ? (
                    <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total} aria-label={t(`notifications.tasks.kinds.${task.kind}.running`)}>
                      <span className="block h-full bg-primary transition-[width]" style={{ width: `${Math.min(100, (done / total) * 100)}%` }} />
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
