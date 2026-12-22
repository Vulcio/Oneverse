import type { SyncClientMessage, SyncPresenting, SyncServerMessage, SyncSession } from "../sync/index.js";
import type { LiveCommandOp } from "./index.js";

/** A command sent and not yet answered: kept to send again after a dropped connection. */
export interface LivePendingCommand {
  id: string;
  op: LiveCommandOp;
  epoch?: number;
}

/** A command's id: random, as LIVE_COMMAND_ID takes it. */
export function liveCommandId(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What an op puts on the screens; undefined when it leaves them as they are. */
function presentedBy(op: LiveCommandOp): SyncPresenting | null | undefined {
  return op.kind === "present" || (op.kind === "tempo" && op.presenting !== undefined) ? (op.presenting ?? null) : undefined;
}

/**
 * A device's commands to a set's live session (issue #247, docs/live-session.md),
 * the same in every client: each sent with an id and kept until the server
 * answers it, `ack` or an error carrying its id. Sent again when the device is
 * back in the set (`rejoined`), since a connection can die without anyone
 * knowing; the server applies a command once whatever happens, and answers a
 * resend as it answered the first. Until then the device shows what it asked
 * for (`view`), not the session from before it: a slide changed on a weak
 * connection doesn't jump back while it's on its way, and does when the
 * server refuses it. Nor between the server's `ack` and the session with it,
 * which comes just after (issue #813).
 */
export class LiveCommands {
  private pending: LivePendingCommand[] = [];
  /** The session last shown (`view`): the one the next answer is about. */
  private seen: SyncSession | null = null;
  /** What the server last took from here for the screens, at `rev` of that session. */
  private taken: { presenting: SyncPresenting | null; rev: number; sessionId?: string; epoch?: number } | null = null;

  /** `send`: the message to the server, false when it couldn't go (no connection): it goes on `rejoined`. */
  constructor(
    private readonly send: (message: SyncClientMessage) => boolean,
    private readonly newId: () => string = liveCommandId,
  ) {}

  /** `op` sent, from the session at `epoch`. Its id. */
  submit(op: LiveCommandOp, epoch?: number): string {
    const command: LivePendingCommand = { id: this.newId(), op, ...(epoch !== undefined && { epoch }) };
    this.pending.push(command);
    this.send({ type: "command", ...command });
    return command.id;
  }

  /** A message from the server: true when it answered one of these commands (it's off the list). */
  receive(message: SyncServerMessage): boolean {
    if ((message.type !== "ack" && message.type !== "error") || !message.id) return false;
    const answered = this.pending.find((command) => command.id === message.id);
    if (!answered) return false;
    this.pending = this.pending.filter((command) => command !== answered);
    const presenting = presentedBy(answered.op);
    if (message.type === "ack" && presenting !== undefined && this.seen) this.taken = { presenting, rev: message.rev, sessionId: this.seen.sessionId, epoch: this.seen.epoch };
    return true;
  }

  /** Back in the set after a dropped connection: every command not answered, sent again, in order. */
  rejoined() {
    for (const command of this.pending) this.send({ type: "command", ...command });
  }

  /** The set left: nothing more to send. */
  clear() {
    this.pending = [];
    this.seen = null;
    this.taken = null;
  }

  /** Whether some command is on its way. */
  get sending(): boolean {
    return this.pending.length > 0;
  }

  /** What the screens show, as this device asked for it last; undefined when nothing's on its way. */
  get presenting(): SyncPresenting | null | undefined {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const presenting = presentedBy(this.pending[i]!.op);
      if (presenting !== undefined) return presenting;
    }
    return undefined;
  }

  /** Whether this device knows better than `session` what the screens show: a command's on its way, or taken since that session. */
  ahead(session: SyncSession | null): boolean {
    return this.sending || this.takenSince(session);
  }

  private takenSince(session: SyncSession | null): boolean {
    const { taken } = this;
    return !!taken && !!session && session.sessionId === taken.sessionId && session.epoch === taken.epoch && session.rev < taken.rev;
  }

  /** The session as this device shows it: the server's, with what it asked the screens to show until the session has it. */
  view(session: SyncSession | null): SyncSession | null {
    this.seen = session;
    const asked = this.presenting;
    const presenting = asked === undefined && this.takenSince(session) ? this.taken!.presenting : asked;
    if (!session || presenting === undefined) return session;
    return { ...session, presenting };
  }
}
