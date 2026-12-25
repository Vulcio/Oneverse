import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { FileUp } from "lucide-react";
import { droppedFiles } from "../lib/dropped-files";
import { cn } from "../lib/utils";

/**
 * Files dropped anywhere in the window, folders too, for a page that takes
 * them (issues #876, #943). While they're held over it, a cover says where
 * they'd go (`title` and `children`). With `refused` the cover shows and
 * nothing is taken; `paused` takes nothing and says nothing, while a dialog
 * is open. A place on the page that takes files itself keeps them, by
 * preventing the event's default. One at a time on a page.
 */
export function FileDrop({ onFiles, paused = false, refused = false, title, className, children }: { onFiles: (files: File[]) => void; paused?: boolean; refused?: boolean; title: string; className?: string; children?: ReactNode }) {
  const [over, setOver] = useState(false);
  /** Something of the page's is dragged: some browsers give a picture as a file too. */
  const own = useRef(false);

  const onDrag = useEffectEvent((event: DragEvent) => {
    if (own.current || event.defaultPrevented || !event.dataTransfer?.types.includes("Files")) return setOver(false);
    // A file field takes files itself.
    if (event.target instanceof HTMLInputElement && event.target.type === "file") return;
    // Never the browser's own: it would open the file in the page's place.
    event.preventDefault();
    event.dataTransfer.dropEffect = paused || refused ? "none" : "copy";
    setOver(!paused && event.type !== "drop");
    if (event.type === "drop" && !paused && !refused) void droppedFiles(event.dataTransfer).then((files) => files.length && onFiles(files));
  });
  useEffect(() => {
    const drag = (event: DragEvent) => onDrag(event);
    // Out of the window, not from one part of the page to another.
    const leave = (event: DragEvent) => !event.relatedTarget && setOver(false);
    const start = () => void (own.current = true);
    const end = () => void (own.current = false);
    for (const type of ["dragenter", "dragover", "drop"] as const) window.addEventListener(type, drag);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    return () => {
      for (const type of ["dragenter", "dragover", "drop"] as const) window.removeEventListener(type, drag);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
    };
  }, []);

  if (!over || paused) return null;
  return (
    <div className={cn("pointer-events-none fixed inset-0 z-40 bg-background/95 p-4", className)} data-testid="drop-cover">
      <div className={cn("flex size-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center", !refused && "border-primary bg-primary/5")}>
        <FileUp className={cn("size-10", refused ? "text-muted-foreground" : "text-primary")} />
        <p className="text-lg font-semibold">{title}</p>
        {children}
      </div>
    </div>
  );
}
