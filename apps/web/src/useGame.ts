import { useCallback, useEffect, useRef, useState } from "react";
import { GameSocket, nameKey, tokenKey } from "./net";
import type { ClientMessage, ClientView, PlayerMeta, RpsPick, Seat } from "./types";

export type Connection = "idle" | "connecting" | "open" | "closed";
export type Difficulty = "easy" | "normal" | "hard";

export interface GameApi {
  code: string | null;
  status: Connection;
  seat: Seat | null;
  view: ClientView | null;
  players: Record<Seat, PlayerMeta | null> | null;
  rematch: { votes: Seat[]; you: boolean } | null;
  error: string | null;
  name: string;
  setName: (name: string) => void;
  createRoom: () => Promise<void>;
  playComputer: (difficulty: Difficulty) => Promise<void>;
  joinRoom: (code: string) => void;
  leave: () => void;
  dismissError: () => void;
  actions: {
    place: (x: number, y: number) => void;
    remove: (id: string) => void;
    ready: (ready: boolean) => void;
    rps: (pick: RpsPick) => void;
    dot: (x: number, y: number) => void;
    clear: () => void;
    fold: () => void;
    cont: () => void;
    rematch: () => void;
  };
}

export const validName = (name: string): boolean => /^[A-Za-z0-9_]{3,16}$/.test(name.trim());
export const validCode = (code: string): boolean => /^[A-Z0-9]{5}$/.test(code.trim().toUpperCase());

let booted = false;

export function useGame(): GameApi {
  const [name, setNameState] = useState<string>(() => localStorage.getItem(nameKey) ?? "");
  const [code, setCode] = useState<string | null>(null);
  const [status, setStatus] = useState<Connection>("idle");
  const [seat, setSeat] = useState<Seat | null>(null);
  const [view, setView] = useState<ClientView | null>(null);
  const [players, setPlayers] = useState<Record<Seat, PlayerMeta | null> | null>(null);
  const [rematch, setRematch] = useState<{ votes: Seat[]; you: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<GameSocket | null>(null);

  const setName = useCallback((next: string) => {
    setNameState(next);
    localStorage.setItem(nameKey, next.trim());
  }, []);

  const connect = useCallback((room: string, playerName: string) => {
    socketRef.current?.close();
    setCode(room);
    setView(null);
    setPlayers(null);
    setRematch(null);
    setError(null);
    setStatus("connecting");
    history.replaceState(null, "", `?room=${room}`);

    const socket = new GameSocket({
      room,
      name: playerName,
      token: localStorage.getItem(tokenKey(room)) ?? undefined,
      onStatus: setStatus,
      onMessage: (message) => {
        switch (message.t) {
          case "welcome":
            setSeat(message.seat);
            localStorage.setItem(tokenKey(room), message.token);
            break;
          case "state":
            setSeat(message.seat);
            setView(message.view);
            setPlayers(message.players);
            setRematch(message.rematch);
            break;
          case "error":
            setError(message.message);
            break;
          default:
            break;
        }
      },
    });

    socketRef.current = socket;
    socket.connect();
  }, []);

  const openRoom = useCallback(
    async (payload: Record<string, unknown>) => {
      const playerName = name.trim();
      if (!validName(playerName)) {
        setError("Pick a name: 3–16 letters, numbers or _");
        return;
      }
      try {
        const response = await fetch("/api/rooms", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!response.ok) throw new Error("could not create a room");
        const body = (await response.json()) as { code: string };
        connect(body.code, playerName);
      } catch {
        setError("Could not reach the server. Try again.");
      }
    },
    [connect, name],
  );

  const createRoom = useCallback(() => openRoom({ mode: "pvp" }), [openRoom]);
  const playComputer = useCallback(
    (difficulty: Difficulty) => openRoom({ mode: "cpu", difficulty }),
    [openRoom],
  );

  const joinRoom = useCallback(
    (raw: string) => {
      const playerName = name.trim();
      if (!validName(playerName)) {
        setError("Pick a name: 3–16 letters, numbers or _");
        return;
      }
      const room = raw.trim().toUpperCase();
      if (!validCode(room)) {
        setError("Room codes are five characters.");
        return;
      }
      connect(room, playerName);
    },
    [connect, name],
  );

  const leave = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    setCode(null);
    setView(null);
    setPlayers(null);
    setSeat(null);
    setStatus("idle");
    history.replaceState(null, "", location.pathname);
  }, []);

  const send = useCallback((message: ClientMessage) => {
    socketRef.current?.send(message);
  }, []);

  // Keep the socket warm on mobile networks.
  useEffect(() => {
    if (status !== "open") return;
    const timer = window.setInterval(() => send({ t: "ping" }), 20_000);
    return () => window.clearInterval(timer);
  }, [send, status]);

  // Rejoin from a shared link or a refresh, once.
  useEffect(() => {
    if (booted) return;
    booted = true;
    const room = new URLSearchParams(location.search).get("room");
    const saved = localStorage.getItem(nameKey);
    if (room && saved && validName(saved) && validCode(room)) {
      setNameState(saved);
      connect(room.toUpperCase(), saved);
    }
  }, [connect]);

  const actions = {
    place: (x: number, y: number) => send({ t: "place", x, y }),
    remove: (id: string) => send({ t: "remove", id }),
    ready: (ready: boolean) => send({ t: "ready", ready }),
    rps: (pick: RpsPick) => send({ t: "rps", pick }),
    dot: (x: number, y: number) => send({ t: "dot", x, y }),
    clear: () => send({ t: "clear" }),
    fold: () => send({ t: "fold" }),
    cont: () => send({ t: "continue" }),
    rematch: () => send({ t: "rematch" }),
  };

  return {
    code,
    status,
    seat,
    view,
    players,
    rematch,
    error,
    name,
    setName,
    createRoom,
    playComputer,
    joinRoom,
    leave,
    dismissError: () => setError(null),
    actions,
  };
}
