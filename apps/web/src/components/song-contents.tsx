import type { SongContents as Contents } from "@oneverse/core";
import { AlignLeft, Music4 } from "lucide-react";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";
import { useSheetMusicOpen } from "#/lib/sheet-view";

type IconProps = { className?: string };

/** A guitar chord: the nut, four strings, two frets and three fingers, readable at 16 pixels. */
function ChordIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" className={className}>
      <path d="M4 4v18M9.33 4v18M14.67 4v18M20 4v18M4 13h16M4 22h16" strokeOpacity={0.6} strokeWidth={1.3} />
      <path d="M3.5 3.5h17" strokeWidth={3.4} />
      <g fill="currentColor" stroke="none">
        <circle cx={14.67} cy={8.9} r={3} />
        <circle cx={9.33} cy={17.6} r={3} />
        <circle cx={20} cy={17.6} r={3} />
      </g>
    </svg>
  );
}

/** A page with "PDF" across it, its letters drawn as strokes cut out of the band. */
function PdfIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 29 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M6 8V4a2 2 0 0 1 2-2h9l6 6M17 2v6h6M6 22.5h17" />
      <path fill="currentColor" stroke="none" fillRule="evenodd" d="M3 10h23a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM5 12.2v6.6h1.6v-2h1.2a2.3 2.3 0 0 0 0-4.6Zm1.6 1.4h1a.9.9 0 0 1 0 1.8h-1ZM12 12.2v6.6h2.2a3.3 3.3 0 0 0 0-6.6Zm1.6 1.5h.6a1.8 1.8 0 0 1 0 3.6h-.6ZM20 12.2v6.6h1.6v-2.5h2.4v-1.4h-2.4v-1.2h2.8v-1.5Z" />
    </svg>
  );
}

/** A player's play button. */
function VideoIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path fillRule="evenodd" d="M6 4.5h12a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4v-7a4 4 0 0 1 4-4ZM10 8.7v6.6l5.6-3.3Z" />
    </svg>
  );
}

/** Each thing a song can have, in the order shown everywhere. */
const KINDS = [
  { key: "lyrics", label: "library.contents.lyrics", icon: AlignLeft },
  { key: "chords", label: "library.contents.chords", icon: ChordIcon },
  { key: "pdf", label: "library.contents.pdf", icon: PdfIcon, className: "w-5.5" },
  { key: "sheet", label: "library.contents.sheet", icon: Music4 },
  { key: "video", label: "library.contents.video", icon: VideoIcon },
] as const satisfies readonly { key: keyof Contents; label: string; icon: ComponentType<IconProps>; className?: string }[];

/**
 * What a song has (issue #1102): a small icon each for lyrics, chords, a PDF,
 * sheet music (where its view is open to this person) and a video, their words
 * on hover and for screen readers. `places` keeps each in its own place, a dot
 * where there's none, so a column of them reads downwards; without it, only
 * those it has, and nothing at all for none.
 */
export function SongContents({ contents, places = false, className }: { contents?: Contents; places?: boolean; className?: string }) {
  const { t } = useTranslation();
  const sheetOpen = useSheetMusicOpen();
  if (!contents) return null;
  const kinds = KINDS.filter((kind) => kind.key !== "sheet" || sheetOpen);
  const has = kinds.filter((kind) => contents[kind.key]);
  if (has.length === 0 && !places) return null;
  const words = has.length > 0 ? has.map((kind) => t(kind.label)).join(", ") : t("library.contents.none");
  return (
    <span role="img" aria-label={words} title={words} className={cn("flex items-center gap-2 text-foreground/75", className)} data-testid="song-contents" data-has={has.map((kind) => kind.key).join(" ")}>
      {(places ? kinds : has).map(({ key, icon: Icon, ...kind }) => (
        <span key={key} className={cn("flex h-4.5 shrink-0 items-center justify-center", "className" in kind ? kind.className : "w-4.5")}>
          {contents[key] ? <Icon className="size-full" /> : <span className="size-1 rounded-full bg-muted-foreground/35" />}
        </span>
      ))}
    </span>
  );
}
