import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { openSheetDrawing, type ChordName } from "#/lib/sheet-drawing";
import { localPaper } from "#/lib/paper";

/** Paper in CSS pixels, 96 an inch. */
const PAPER = { a4: { width: 794, height: 1123, css: "210mm 297mm" }, letter: { width: 816, height: 1056, css: "8.5in 11in" } };
/** Half an inch: most printers can't reach the edges. */
const MARGIN = 48;

/**
 * Sheet music on paper (issue #1055), as it's shown: its voices, instrument,
 * key, verse and chord names, for the browser's print dialog - printed, or
 * saved as a PDF. Mounted to print, it calls `onDone` once the dialog is
 * closed, or with false when it couldn't be drawn.
 */
export function SheetPrint({ written, chordName, size, title, credits, part, onDone }: { written: string; chordName?: ChordName; size: number; title: string; credits: string | null; part: string; onDone: (drawn: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const { css, ...paper } = PAPER[localPaper()];
  useEffect(() => {
    let done = false;
    const finish = () => {
      if (!done) onDone(true);
      done = true;
    };
    openSheetDrawing(host.current!, written, { chordName, paper: { ...paper, margin: MARGIN, title, subtitle: part, composer: credits ?? "" } })
      .then((drawing) => {
        if (done) return;
        // Staves 6 mm high at the usual size, for a hymn on a page or two.
        drawing.draw(size * 0.56);
        window.addEventListener("afterprint", finish, { once: true });
        // Some browsers' print() waits for the dialog, others' returns at once: either way, afterprint says it's closed.
        window.print();
      })
      .catch(() => {
        if (!done) onDone(false);
        done = true;
      });
    return () => {
      done = true;
      window.removeEventListener("afterprint", finish);
    };
    // Printed once, as it was when asked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div className="sheet-print" data-testid="sheet-print-pages" aria-hidden>
      <style>{`
        @page { size: ${css}; margin: 0; }
        .sheet-print { position: fixed; left: 0; top: 0; z-index: -1; width: ${paper.width}px; opacity: 0; pointer-events: none; }
        .sheet-print svg { display: block; }
        .sheet-print-pages > * { break-after: page; }
        .sheet-print-pages > :last-child { break-after: auto; }
        @media print {
          html, body { background: none !important; }
          body > *:not(.sheet-print) { display: none !important; }
          .sheet-print { position: static; opacity: 1; z-index: auto; }
        }
      `}</style>
      <div ref={host} className="sheet-print-pages" />
    </div>,
    document.body,
  );
}
