import type { RpsPick, Seat } from "@lol/engine";
import type { ClientView } from "@lol/engine";

export const PROTOCOL = 1;

export type ClientMessage =
  | { t: "join"; name: string; token?: string; v: number }
  | { t: "place"; x: number; y: number }
  | { t: "move"; id: string; x: number; y: number }
  | { t: "remove"; id: string }
  | { t: "ready"; ready: boolean }
  | { t: "rps"; pick: RpsPick }
  | { t: "dot"; x: number; y: number }
  | { t: "clear" }
  | { t: "fold" }
  | { t: "continue" }
  | { t: "rematch" }
  | { t: "ping" };

export interface PlayerMeta {
  name: string;
  connected: boolean;
}

export type ServerMessage =
  | { t: "welcome"; code: string; seat: Seat; token: string }
  | {
      t: "state";
      code: string;
      seat: Seat;
      view: ClientView;
      players: Record<Seat, PlayerMeta | null>;
      rematch: { votes: Seat[]; you: boolean };
    }
  | { t: "error"; code: string; message: string }
  | { t: "pong" };

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isString = (v: unknown): v is string => typeof v === "string";

export function parseClientMessage(raw: string): ClientMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const m = parsed as Record<string, unknown>;
  if (!isString(m.t)) return null;

  switch (m.t) {
    case "join":
      if (!isString(m.name)) return null;
      return {
        t: "join",
        name: m.name,
        v: isNumber(m.v) ? m.v : 0,
        ...(isString(m.token) ? { token: m.token } : {}),
      };
    case "place":
    case "dot":
      if (!isNumber(m.x) || !isNumber(m.y)) return null;
      return { t: m.t, x: m.x, y: m.y };
    case "move":
      if (!isString(m.id) || !isNumber(m.x) || !isNumber(m.y)) return null;
      return { t: "move", id: m.id, x: m.x, y: m.y };
    case "remove":
      if (!isString(m.id)) return null;
      return { t: "remove", id: m.id };
    case "ready":
      if (typeof m.ready !== "boolean") return null;
      return { t: "ready", ready: m.ready };
    case "rps":
      if (m.pick !== "rock" && m.pick !== "paper" && m.pick !== "scissors") return null;
      return { t: "rps", pick: m.pick as RpsPick };
    case "clear":
      return { t: "clear" };
    case "fold":
      return { t: "fold" };
    case "continue":
      return { t: "continue" };
    case "rematch":
      return { t: "rematch" };
    case "ping":
      return { t: "ping" };
    default:
      return null;
  }
}

const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

export function cleanName(raw: string): string | null {
  const name = raw.trim();
  if (!NAME_RE.test(name)) return null;
  return name;
}
