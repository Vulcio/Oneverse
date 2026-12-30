/** A bar on the page, in pixels from the drawing's corner, all its staves together. */
export interface DrawnBar {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Where its notes are: quarter notes from its start, and pixels. */
  notes: { at: number; left: number }[];
}

export interface SheetDrawing {
  /** Draws it again, as wide as its element is now. The bars by their place in the file. */
  draw(zoom: number): DrawnBar[];
}

/**
 * Draws a MusicXML score in an element. The only place that knows which
 * library draws (OpenSheetMusicDisplay, loaded when a score is first opened:
 * issue #1043): what's played, and where the music is, never comes from it.
 */
export async function openSheetDrawing(host: HTMLElement, musicXml: string): Promise<SheetDrawing> {
  const { ChordSymbolEnum, OpenSheetMusicDisplay } = await import("opensheetmusicdisplay");
  host.replaceChildren();
  const display = new OpenSheetMusicDisplay(host, {
    backend: "svg",
    autoResize: false,
    // The page has the song's title and credits, and the voices' names.
    drawTitle: false,
    drawSubtitle: false,
    drawComposer: false,
    drawLyricist: false,
    drawPartNames: false,
    drawCredits: false,
    // Many files leave out how eighth notes are joined; one that says is right.
    autoBeam: !musicXml.includes("<beam "),
    // Every bar keeps its place: several bars of rest aren't drawn as one.
    autoGenerateMultipleRestMeasuresFromRestMeasures: false,
  });
  // To the edges: the page has its own margins.
  const rules = display.EngravingRules;
  rules.PageLeftMargin = rules.PageRightMargin = rules.PageTopMargin = rules.PageBottomMargin = 1;
  // G6, as musicians write it, not Gmaj6.
  rules.setChordSymbolLabelText(ChordSymbolEnum.majorsixth, "6");
  await display.load(musicXml);
  return {
    draw(zoom) {
      display.zoom = zoom;
      display.render();
      const pixels = 10 * zoom;
      return display.GraphicSheet.MeasureList.map((staves): DrawnBar => {
        const shown = staves.filter(Boolean);
        const first = shown[0]?.PositionAndShape;
        const last = shown.at(-1)?.PositionAndShape;
        if (!first || !last) return { left: 0, top: 0, width: 0, height: 0, notes: [] };
        const notes = new Map<number, number>();
        for (const staff of shown) for (const entry of staff.staffEntries) notes.set(entry.relInMeasureTimestamp.RealValue * 4, entry.PositionAndShape.AbsolutePosition.x * pixels);
        return {
          left: first.AbsolutePosition.x * pixels,
          top: first.AbsolutePosition.y * pixels,
          width: first.Size.width * pixels,
          // A staff is four spaces high.
          height: (last.AbsolutePosition.y - first.AbsolutePosition.y + 4) * pixels,
          notes: [...notes].map(([at, left]) => ({ at, left })).sort((a, b) => a.at - b.at),
        };
      });
    },
  };
}
