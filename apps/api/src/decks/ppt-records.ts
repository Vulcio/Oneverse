import { openContainer, PptUnreadable } from "./ppt-container.js";

/** One record of an old PowerPoint (or of a drawing in it): what it is, and its data; a container's data is other records. */
export interface PptRecord {
  type: number;
  /** A number whose meaning depends on the record (which text it styles, which shape it is). */
  instance: number;
  container: boolean;
  data: Buffer;
}

/** The record types read here, as Microsoft's MS-PPT and MS-ODRAW number them. */
export const RT = {
  document: 1000,
  documentAtom: 1001,
  slide: 1006,
  slideAtom: 1007,
  notes: 1008,
  notesAtom: 1009,
  environment: 1010,
  slidePersistAtom: 1011,
  mainMaster: 1016,
  slideShowInfoAtom: 1017,
  externalObjects: 1033,
  drawingGroup: 1035,
  drawing: 1036,
  list: 2000,
  bulletPictures: 2040,
  bulletPicture: 2041,
  fonts: 2005,
  colorScheme: 2032,
  placeholderAtom: 3011,
  outlineTextRef: 3998,
  textHeader: 3999,
  textChars: 4000,
  textStyle: 4001,
  masterStyle: 4003,
  characterDefaults: 4004,
  paragraphDefaults: 4005,
  ruler: 4006,
  textBytes: 4008,
  textStyle9: 4012,
  masterStyle9: 4013,
  outlineStyle9: 4014,
  outlineStyle9Header: 4015,
  fontEntity: 4023,
  string: 4026,
  hyperlinkAtom: 4051,
  hyperlink: 4055,
  slideNumberMark: 4056,
  headersFooters: 4057,
  headersFootersAtom: 4058,
  interactiveRange: 4063,
  slideList: 4080,
  animationAtom: 4081,
  interactive: 4082,
  interactiveAtom: 4083,
  userEdit: 4085,
  currentUser: 4086,
  dateMark: 4087,
  genericDateMark: 4088,
  headerMark: 4089,
  footerMark: 4090,
  rtfDateMark: 4117,
  animation: 4116,
  tags: 5000,
  binaryTag: 5002,
  binaryTagData: 5003,
  persistDirectory: 6002,
  drawings: 0xf000,
  blips: 0xf001,
  drawingContainer: 0xf002,
  group: 0xf003,
  shapeContainer: 0xf004,
  blipEntry: 0xf007,
  groupRect: 0xf009,
  shape: 0xf00a,
  options: 0xf00b,
  clientTextbox: 0xf00d,
  childAnchor: 0xf00f,
  clientAnchor: 0xf010,
  clientData: 0xf011,
  moreOptions: 0xf121,
  evenMoreOptions: 0xf122,
} as const;

/** The most records read from one file, so a file made to be slow isn't. */
const MOST_RECORDS = 2_000_000;

/**
 * An old PowerPoint's records (issue #841): the live version of its document,
 * and of each part its document names by number (slides, masters, notes). The
 * file grows by each save adding what changed at its end, so a part's place is
 * found from the last save's directory back to the first.
 */
export class PptFile {
  readonly document: PptRecord;
  /** The pictures' stream, empty when there are none. */
  readonly pictures: Buffer;
  private readonly stream: Buffer;
  private readonly places = new Map<number, number>();
  private count = 0;

  constructor(file: Buffer) {
    const streams = openContainer(file);
    const stream = streams.get("PowerPoint Document");
    if (["PP40", "PowerPoint 4.0", "PersistentStorage Directory"].some((name) => streams.has(name))) throw new PptUnreadable("This PowerPoint is from before 1997: open it in PowerPoint and save it as a .pptx first");
    if (!stream) {
      if (streams.has("EncryptedPackage") || streams.has("EncryptedSummary")) throw new PptUnreadable("This PowerPoint is protected by a password: remove it in PowerPoint, then import the file again");
      throw new PptUnreadable("This isn't a PowerPoint file");
    }
    this.stream = stream();
    this.pictures = streams.get("Pictures")?.() ?? Buffer.alloc(0);
    if (streams.has("EncryptedSummary")) throw new PptUnreadable("This PowerPoint is protected by a password: remove it in PowerPoint, then import the file again");

    const user = streams.get("Current User")?.();
    let edit = user && user.length >= 20 ? user.readUInt32LE(16) : -1;
    if (this.at(edit)?.type !== RT.userEdit) edit = this.lastEdit();
    let document: number | null = null;
    const seen = new Set<number>();
    while (edit > 0 && !seen.has(edit)) {
      seen.add(edit);
      const record = this.at(edit);
      if (record?.type !== RT.userEdit || record.data.length < 20) break;
      document ??= record.data.readUInt32LE(16);
      // A longer one names the key the rest is encrypted with.
      if (record.data.length >= 32 && record.data.readUInt32LE(28) !== 0) throw new PptUnreadable("This PowerPoint is protected by a password: remove it in PowerPoint, then import the file again");
      this.readDirectory(record.data.readUInt32LE(12));
      edit = record.data.readUInt32LE(8);
    }
    const found = document === null ? null : this.part(document);
    if (found?.type !== RT.document) throw new PptUnreadable("This PowerPoint is damaged");
    this.document = found;
  }

  /** A slide, master or notes page by its number in the directory. */
  part(number: number): PptRecord | null {
    const place = this.places.get(number);
    return place === undefined ? null : this.at(place);
  }

  /** The records in a container, or in any run of bytes; one cut short by the end of its container is given what there is. */
  records(data: Buffer): PptRecord[] {
    const found: PptRecord[] = [];
    let at = 0;
    while (at + 8 <= data.length) {
      if (++this.count > MOST_RECORDS) throw new PptUnreadable("This PowerPoint has too many parts to be read");
      const record = recordAt(data, at);
      found.push(record);
      at += 8 + data.readUInt32LE(at + 4);
    }
    return found;
  }

  children(record: PptRecord | null | undefined): PptRecord[] {
    return record?.container ? this.records(record.data) : [];
  }

  child(record: PptRecord | null | undefined, type: number, instance?: number): PptRecord | null {
    return this.children(record).find((one) => one.type === type && (instance === undefined || one.instance === instance)) ?? null;
  }

  private at(place: number): PptRecord | null {
    return place >= 0 && place + 8 <= this.stream.length ? recordAt(this.stream, place) : null;
  }

  /** Runs of places, each with its first part's number (20 bits) and how many follow (12). A part placed by a later save keeps that one. */
  private readDirectory(place: number) {
    const directory = this.at(place);
    if (directory?.type !== RT.persistDirectory) return;
    const { data } = directory;
    let at = 0;
    while (at + 4 <= data.length) {
      const head = data.readUInt32LE(at);
      at += 4;
      for (let index = 0; index < head >>> 20 && at + 4 <= data.length; index++, at += 4) {
        const number = (head & 0xfffff) + index;
        if (!this.places.has(number)) this.places.set(number, data.readUInt32LE(at));
      }
    }
  }

  /** The last save, when the file doesn't say where it is. */
  private lastEdit(): number {
    let last = -1;
    for (let at = 0; at + 8 <= this.stream.length; at += 8 + this.stream.readUInt32LE(at + 4)) if (this.stream.readUInt16LE(at + 2) === RT.userEdit) last = at;
    return last;
  }
}

function recordAt(data: Buffer, at: number): PptRecord {
  const head = data.readUInt16LE(at);
  return { type: data.readUInt16LE(at + 2), instance: head >> 4, container: (head & 0xf) === 0xf, data: data.subarray(at + 8, Math.min(data.length, at + 8 + data.readUInt32LE(at + 4))) };
}
