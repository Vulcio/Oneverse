import { getApiUrl } from "@oneverse/app/public-env";
import { cn } from "@oneverse/ui/lib/utils";

/** The address of a section's picture (issue #1075), from the key the section names it by. */
export function sectionImageUrl(image: string, displayPx: number): string {
  return `${getApiUrl()}/section-images/${image}?size=${displayPx * 2}`;
}

/** A section's picture beside its name, whole whatever its shape; nothing without one. The name says it already, so it has no text. */
export function SectionImage({ image, className }: { image: string | null | undefined; className?: string }) {
  if (!image) return null;
  return <img src={sectionImageUrl(image, 48)} alt="" loading="lazy" className={cn("size-10 shrink-0 object-contain", className)} data-testid="section-image" />;
}
