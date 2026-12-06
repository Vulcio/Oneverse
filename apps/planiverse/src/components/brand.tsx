import { CalendarDays } from "lucide-react";

/** Oneverse Plan's name and mark (Planiverse until #539), above a signed-out page and in the header; `compact`: the mark alone on a phone, where the header is full. */
export function PlaniverseBrand({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <CalendarDays className="size-6 text-primary" />
      {compact ? <span className="hidden whitespace-nowrap sm:inline">Oneverse Plan</span> : "Oneverse Plan"}
    </>
  );
}
