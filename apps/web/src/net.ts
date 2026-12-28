import type { ClientMessage, ServerMessage } from "./types";

export interface SocketOptions {
  room: string;
  name: string;
  token?: string;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: "connecting" | "open" | "closed") => void;
}

const WS_BASE = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
const RETRY_MS = 1500;

/**
 * One WebSocket per seat, with the join handshake on every (re)connect and
 * the session token kept fresh from `welcome`.
 */
export class GameSocket {
  private socket: WebSocket | null = null;
  private token: string | undefined;
  private closedByUser = false;
  private retry: number | undefined;
  private attempts = 0;

  constructor(private readonly opts: SocketOptions) {
    this.token = opts.token;
  }

  connect(): void {
    if (this.closedByUser) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.opts.onStatus("connecting");
    const socket = new WebSocket(`${WS_BASE}/ws/room/${this.opts.room}`);
    this.socket = socket;

    socket.onopen = () => {
      this.attempts = 0;
      this.opts.onStatus("open");
      socket.send(
        JSON.stringify({
          t: "join",
          name: this.opts.name,
          v: 1,
          ...(this.token ? { token: this.token } : {}),
        }),
      );
    };

    socket.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      if (message.t === "welcome") this.token = message.token;
      this.opts.onMessage(message);
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.opts.onStatus("closed");
      this.socket = null;
      if (this.closedByUser) return;
      this.attempts += 1;
      this.retry = window.setTimeout(() => this.connect(), Math.min(5000, RETRY_MS * this.attempts));
    };

    socket.onerror = () => {
      /* onclose follows */
    };
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify(message));
  }

  close(): void {
    this.closedByUser = true;
    if (this.retry) window.clearTimeout(this.retry);
    this.socket?.close();
    this.socket = null;
  }
}

export const tokenKey = (room: string): string => `lol:token:${room}`;
export const nameKey = "lol:name";
