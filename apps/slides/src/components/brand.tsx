import { Presentation } from "lucide-react";

/** Oneverse Slides' name and mark (issue #646); `compact`: the mark alone on a phone, where the header is full. */
export function SlidesBrand({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <Presentation className="size-6 text-primary" />
      {compact ? <span className="hidden whitespace-nowrap sm:inline">Oneverse Slides</span> : "Oneverse Slides"}
    </>
  );
}
