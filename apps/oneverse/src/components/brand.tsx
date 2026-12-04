import { CircleDot } from "lucide-react";

/** Oneverse's name and mark, above its pages; `compact`: the mark alone on a phone, where the header is full. */
export function OneverseBrand({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <CircleDot className="size-6 text-primary" />
      {compact ? <span className="hidden sm:inline">Oneverse</span> : "Oneverse"}
    </>
  );
}
