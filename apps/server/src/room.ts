import { randomBytes } from "node:crypto";
import type { WebSocket } from "ws";
import { WebSocket as WS } from "ws";
import { Game, type Phase, type RpsPick, type Seat } from "@lol/engine";
import type { ClientMessage, PlayerMeta, ServerMessage } from "./protocol.js";
import { cleanName } from "./protocol.js";
import { CpuPlayer, type Difficulty } from "./cpu.js";

const SEATS: Seat[] = ["A", "B"];
const LOOP_MS = 100;
const BROADCAST_MS = 250;
const DEFAULT_GRACE_MS = 45_000;

export interface RoomOptions {
  code: string;
  rng?: () => number;
  graceMs?: number;
  /**
   * Test/dev only: multiplies the clock. speed=100 turns a 10 s memorise
   * phase into 100 ms of wall time. Always 1 in production.
   */
  speed?: number;
  /** Fill seat B with a computer player. */
  cpu?: { difficulty: Difficulty };
}

interface SeatSlot {
  token: string;
  name: string;
  socket: WebSocket | null;
  disconnectedAt: number | null;
  /** The seat is played by the server, not a socket. */
  bot?: boolean;
}

export interface JoinResult {
  ok: boolean;
  seat?: Seat;
  token?: string;
  error?: string;
}

export class Room {
  readonly code: string;
  private game: Game;
  private seats: Record<Seat, SeatSlot | null> = { A: null, B: null };
  private readonly rng: () => number;
  private readonly graceMs: number;
  private readonly speed: number;
  private readonly loop: NodeJS.Timeout;
  private lastTick = Date.now();
  private lastBroadcast = 0;
  private lastPhase: Phase = "placement";
  private lastSent: Record<Seat, string> = { A: "", B: "" };
  private rematchVotes = new Set<Seat>();
  private destroyed = false;
  private started = false;
  private readonly cpu: CpuPlayer | null = null;
  lastActivity = Date.now();

  constructor(opts: RoomOptions) {
    this.code = opts.code;
    this.rng = opts.rng ?? Math.random;
    this.graceMs = opts.graceMs ?? DEFAULT_GRACE_MS;
    this.speed = opts.speed ?? 1;
    this.game = new Game({ rng: this.rng });

    if (opts.cpu) {
      const seat: Seat = "B";
      this.cpu = new CpuPlayer(seat, opts.cpu.difficulty, this.rng, this.speed);
      this.seats[seat] = {
        token: `cpu-${randomBytes(8).toString("hex")}`,
        name: "Computer",
        socket: null,
        disconnectedAt: null,
        bot: true,
      };
    }

    this.loop = setInterval(() => this.tickLoop(), LOOP_MS);
    this.loop.unref?.();
  }

  // ------------------------------------------------------------------- seats

  join(socket: WebSocket, rawName: string, token?: string): JoinResult {
    const name = cleanName(rawName);
    if (!name) return { ok: false, error: "bad-name" };

    if (token) {
      const seat = SEATS.find((s) => this.seats[s]?.token === token);
      if (seat) {
        const slot = this.seats[seat];
        if (slot) {
          if (slot.socket && slot.socket !== socket) {
            this.send(slot.socket, { t: "error", code: "replaced", message: "joined from another device" });
            slot.socket.close(4002, "replaced");
          }
          slot.socket = socket;
          slot.disconnectedAt = null;
          slot.name = name;
          this.lastSent[seat] = "";
          this.lastActivity = Date.now();
          if (this.isFull()) this.started = true;
          return { ok: true, seat, token: slot.token };
        }
      }
    }

    const free = SEATS.find((s) => this.seats[s] === null);
    if (!free) return { ok: false, error: "room-full" };

    const fresh = randomBytes(18).toString("base64url");
    this.seats[free] = {
      token: fresh,
      name,
      socket,
      disconnectedAt: null,
    };
    this.lastSent[free] = "";
    this.lastActivity = Date.now();
    if (this.isFull()) this.started = true;
    return { ok: true, seat: free, token: fresh };
  }

  /** Only clears the seat if the closing socket is still the current one. */
  dropSocket(seat: Seat, socket: WebSocket): void {
    const slot = this.seats[seat];
    if (!slot || slot.socket !== socket) return;
    slot.socket = null;
    slot.disconnectedAt = Date.now();
    this.lastActivity = Date.now();
    this.broadcast();
  }

  /** Server hook after a successful join, so both seats get fresh state. */
  push(): void {
    this.broadcast();
  }

  hasToken(token: string): boolean {
    return SEATS.some((s) => this.seats[s]?.token === token);
  }

  isFull(): boolean {
    return SEATS.every((s) => this.seats[s] !== null);
  }

  /** Neither seat has ever been taken. */
  isEmpty(): boolean {
    return SEATS.every((s) => this.seats[s] === null);
  }

  hasNoSockets(): boolean {
    return SEATS.every((s) => this.seats[s]?.socket == null);
  }

  get phase(): string {
    return this.game.state.phase;
  }

  get playerCount(): number {
    return SEATS.filter((s) => this.seats[s] !== null).length;
  }

  // ---------------------------------------------------------------- messages

  handle(seat: Seat, msg: ClientMessage): void {
    const slot = this.seats[seat];
    if (!slot) return;
    this.lastActivity = Date.now();

    const respond = (result: { ok: boolean; error?: string }, fallback: string): void => {
      if (!result.ok) {
        this.sendError(seat, fallback, result.error ?? "not allowed");
        return;
      }
      this.broadcast();
    };

    switch (msg.t) {
      case "ping":
        if (slot.socket) this.send(slot.socket, { t: "pong" });
        return;
      case "place":
        respond(this.game.place(seat, { x: msg.x, y: msg.y }), "place");
        return;
      case "move":
        respond(this.game.moveStrawMan(seat, msg.id, { x: msg.x, y: msg.y }), "move");
        return;
      case "remove":
        respond(this.game.removeStrawMan(seat, msg.id), "remove");
        return;
      case "ready":
        respond(this.game.setReady(seat, msg.ready), "ready");
        return;
      case "rps":
        respond(this.game.pickRps(seat, msg.pick as RpsPick), "rps");
        return;
      case "dot":
        respond(this.game.placeDot(seat, { x: msg.x, y: msg.y }), "dot");
        return;
      case "clear":
        respond(this.game.clearDot(seat), "clear");
        return;
      case "fold":
        respond(this.game.commit(seat), "fold");
        return;
      case "continue":
        respond(this.game.revealDone(seat), "continue");
        return;
      case "rematch": {
        if (this.game.state.phase !== "over") {
          this.sendError(seat, "rematch", "the match is still running");
          return;
        }
        this.rematchVotes.add(seat);
        if (this.cpu) this.rematchVotes.add(this.cpu.seat);
        if (this.rematchVotes.size === 2 && this.game.state.phase === "over") {
          this.rematchVotes.clear();
          this.cpu?.forget();
          this.game = new Game({ rng: this.rng });
          this.lastPhase = this.game.state.phase;
          this.lastTick = Date.now();
        }
        this.broadcast();
        return;
      }
      case "join":
        this.sendError(seat, "join", "already joined");
        return;
      default:
        return;
    }
  }

  // ------------------------------------------------------------------- clock

  private tickLoop(): void {
    if (this.destroyed) return;
    const now = Date.now();
    const dt = Math.min(1000, now - this.lastTick);
    this.lastTick = now;

    // The sheet does not start until both seats are taken (or the CPU is seated
    // and its human has arrived).
    if (!this.isFull() || !this.started) return;

    this.game.tick(dt * this.speed);
    this.cpu?.update(this.game, now);
    this.enforceGrace(now);

    // Always emit the first state of a new phase, even if the throttle says no.
    if (this.game.state.phase !== this.lastPhase) {
      this.lastPhase = this.game.state.phase;
      this.broadcast();
      return;
    }

    if (now - this.lastBroadcast >= BROADCAST_MS) this.broadcast();
  }

  private enforceGrace(now: number): void {
    if (this.game.state.phase === "over") return;
    for (const seat of SEATS) {
      const slot = this.seats[seat];
      if (!slot || slot.socket || slot.disconnectedAt === null) continue;
      if (now - slot.disconnectedAt < this.graceMs) continue;
      slot.disconnectedAt = now; // fire once
      this.game.forfeit(seat);
      this.broadcast();
      return;
    }
  }

  // -------------------------------------------------------------- broadcast

  private broadcast(): void {
    this.lastBroadcast = Date.now();
    for (const seat of SEATS) {
      const socket = this.seats[seat]?.socket;
      if (!socket || socket.readyState !== WS.OPEN) continue;

      // Skip identical payloads: idle rooms and finished matches go quiet.
      const payload = JSON.stringify(this.stateMessage(seat));
      if (payload === this.lastSent[seat]) continue;
      this.lastSent[seat] = payload;
      this.sendRaw(socket, payload);
    }
  }

  private stateMessage(seat: Seat): ServerMessage {
    return {
      t: "state",
      code: this.code,
      seat,
      view: this.game.viewFor(seat),
      players: {
        A: this.meta("A"),
        B: this.meta("B"),
      },
      rematch: { votes: [...this.rematchVotes], you: this.rematchVotes.has(seat) },
    };
  }

  private meta(seat: Seat): PlayerMeta | null {
    const slot = this.seats[seat];
    if (!slot) return null;
    return { name: slot.name, connected: slot.bot === true || slot.socket !== null };
  }

  private sendError(seat: Seat, code: string, message: string): void {
    const socket = this.seats[seat]?.socket;
    if (!socket) return;
    this.send(socket, { t: "error", code, message });
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    this.sendRaw(socket, JSON.stringify(message));
  }

  private sendRaw(socket: WebSocket, payload: string): void {
    if (socket.readyState !== WS.OPEN) return;
    try {
      socket.send(payload);
    } catch {
      /* socket went away between the check and the write */
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this.loop);
    for (const seat of SEATS) {
      const socket = this.seats[seat]?.socket;
      if (socket) socket.close(1001, "room closed");
    }
  }
}
