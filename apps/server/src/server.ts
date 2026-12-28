import { randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import type { Duplex } from "node:stream";
import type { Seat } from "@lol/engine";
import { WebSocketServer, WebSocket as WS } from "ws";
import { PROTOCOL, parseClientMessage, type ServerMessage } from "./protocol.js";
import { Room } from "./room.js";
import { isDifficulty, type Difficulty } from "./cpu.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_PATH = /^\/ws\/room\/([A-Z0-9]{5})$/;
const ROOM_API = /^\/api\/rooms\/([A-Z0-9]{5})$/;
const SWEEP_MS = 30_000;

/** Production build of the web client, served from the same origin. */
const WEB_DIST = resolve(process.env.WEB_DIST ?? "apps/web/dist");

const MAX_ROOMS = 300;
const MAX_SOCKETS = 500;
const MAX_SOCKETS_PER_IP = 10;
const ROOMS_PER_MINUTE = 8;

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' ws: wss:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
};

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
};

export interface ServerOptions {
  port?: number;
  host?: string;
  allowedOrigins?: string[];
  rng?: () => number;
  graceMs?: number;
  /** Test/dev clock multiplier, see RoomOptions. */
  speed?: number;
  /** How long an abandoned room is kept for reconnects. */
  roomTtlMs?: number;
}

export interface ServerHandle {
  port: number;
  url: string;
  rooms: Map<string, Room>;
  close: () => Promise<void>;
}

const STATUS: Record<number, string> = {
  400: "Bad Request",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  429: "Too Many Requests",
};

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    ...SECURITY_HEADERS,
  });
  res.end(payload);
}

/** The client IP as Cloudflare sees it, falling back to the socket. */
function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers["cf-connecting-ip"];
  if (typeof forwarded === "string" && forwarded.length > 0 && forwarded.length < 64) {
    return forwarded;
  }
  return req.socket.remoteAddress ?? "unknown";
}

/**
 * Same-origin policy for state-changing requests. Requests without an Origin
 * header (curl, native clients) are allowed; browsers must come from our host.
 */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

class WindowLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  take(key: string): boolean {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || now > entry.resetAt) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (entry.count >= this.limit) return false;
    entry.count += 1;
    return true;
  }

  sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.hits) {
      if (now > entry.resetAt) this.hits.delete(key);
    }
  }
}

async function serveStatic(pathname: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  if (pathname.includes("%") || pathname.includes("\0")) return false;
  const relative = pathname === "/" ? "/index.html" : pathname;
  const file = resolve(WEB_DIST, `.${relative}`);

  // Path traversal guard: the resolved file must stay inside the build.
  if (file !== WEB_DIST && !file.startsWith(WEB_DIST + sep)) return false;

  try {
    const info = await stat(file);
    if (!info.isFile()) return false;
    const data = await readFile(file);
    const ext = extname(file).toLowerCase();
    const immutable = relative.startsWith("/assets/");
    res.writeHead(200, {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      ...SECURITY_HEADERS,
    });
    res.end(req.method === "HEAD" ? undefined : data);
    return true;
  } catch {
    return false;
  }
}

/** Small JSON body reader for room creation; nothing else takes a body. */
function readBody(req: IncomingMessage, limit = 1024): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        rejectBody(new Error("too-large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rejectBody);
  });
}

function reject(socket: Duplex, status: number, message: string): void {
  const reason = STATUS[status] ?? "Error";
  socket.write(
    `HTTP/1.1 ${status} ${reason}\r\n` +
      "Connection: close\r\n" +
      "Content-Type: text/plain\r\n" +
      `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n` +
      message,
  );
  socket.destroy();
}

function send(ws: WS, message: ServerMessage): void {
  if (ws.readyState !== WS.OPEN) return;
  try {
    ws.send(JSON.stringify(message));
  } catch {
    /* the close event will clean up */
  }
}

function newCode(rooms: Map<string, Room>): string {
  const bytes = randomBytes(5);
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return rooms.has(code) ? newCode(rooms) : code;
}

export async function startServer(opts: ServerOptions = {}): Promise<ServerHandle> {
  const rooms = new Map<string, Room>();
  const allowedOrigins = opts.allowedOrigins ?? [];
  const roomTtlMs = opts.roomTtlMs ?? 120_000;
  const roomLimiter = new WindowLimiter(ROOMS_PER_MINUTE, 60_000);
  const socketsPerIp = new Map<string, number>();

  const httpServer = createHttpServer((req: IncomingMessage, res: ServerResponse) => {
    void handleRequest(req, res).catch(() => {
      if (!res.headersSent) json(res, 500, { error: "server-error" });
      else res.end();
    });
  });

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const forwardedProto = req.headers["x-forwarded-proto"];
    const hostHeader = req.headers.host ?? "";

    // Behind the tunnel, refuse plain HTTP. Local development has no proxy header.
    if (forwardedProto === "http" && !/^(localhost|127\.0\.0\.1|\[::1\])/.test(hostHeader)) {
      res.writeHead(301, {
        Location: `https://${hostHeader}${req.url ?? "/"}`,
        ...SECURITY_HEADERS,
      });
      res.end();
      return;
    }

    for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(key, value);
    if (forwardedProto === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000");
    }

    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "POST") {
      res.writeHead(405, { Allow: "GET, HEAD, POST", ...SECURITY_HEADERS });
      res.end();
      return;
    }

    if (url.pathname === "/health") {
      json(res, 200, { ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) });
      return;
    }

    if (url.pathname === "/api/rooms" && req.method === "POST") {
      if (!sameOrigin(req)) {
        json(res, 403, { error: "bad-origin" });
        return;
      }
      const ip = clientIp(req);
      if (!roomLimiter.take(ip)) {
        json(res, 429, { error: "slow-down" });
        return;
      }
      if (rooms.size >= MAX_ROOMS) {
        json(res, 503, { error: "full" });
        return;
      }

      let body: Record<string, unknown> = {};
      try {
        const raw = await readBody(req);
        if (raw.trim().length > 0) body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        json(res, 400, { error: "bad-body" });
        return;
      }

      const vsComputer = body.mode === "cpu";
      const difficulty: Difficulty = isDifficulty(body.difficulty) ? body.difficulty : "normal";
      const code = newCode(rooms);
      rooms.set(
        code,
        new Room({
          code,
          rng: opts.rng,
          graceMs: opts.graceMs,
          speed: opts.speed,
          ...(vsComputer ? { cpu: { difficulty } } : {}),
        }),
      );
      json(res, 201, { code });
      return;
    }

    const roomMatch = ROOM_API.exec(url.pathname);
    if (roomMatch && req.method === "GET") {
      const room = rooms.get(roomMatch[1]!);
      if (!room) {
        json(res, 404, { error: "no-room" });
        return;
      }
      json(res, 200, {
        code: room.code,
        players: room.playerCount,
        phase: room.phase,
        full: room.isFull(),
      });
      return;
    }

    if (await serveStatic(url.pathname, req, res)) return;

    json(res, 404, { error: "not-found" });
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  httpServer.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const match = ROOM_PATH.exec(url.pathname);
    if (!match) {
      reject(socket, 404, "not-found");
      return;
    }
    if (allowedOrigins.length > 0) {
      if (!allowedOrigins.includes(req.headers.origin ?? "")) {
        reject(socket, 403, "origin-not-allowed");
        return;
      }
    } else if (!sameOrigin(req)) {
      reject(socket, 403, "origin-not-allowed");
      return;
    }

    const ip = clientIp(req);
    if ((socketsPerIp.get(ip) ?? 0) >= MAX_SOCKETS_PER_IP) {
      reject(socket, 429, "too-many-connections");
      return;
    }
    if (wss.clients.size >= MAX_SOCKETS) {
      reject(socket, 429, "full");
      return;
    }

    const room = rooms.get(match[1]!);
    if (!room) {
      reject(socket, 404, "no-room");
      return;
    }
    const token = url.searchParams.get("token") ?? undefined;
    if (room.isFull() && !(token && room.hasToken(token))) {
      reject(socket, 409, "room-full");
      return;
    }

    socketsPerIp.set(ip, (socketsPerIp.get(ip) ?? 0) + 1);
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.once("close", () => {
        const count = (socketsPerIp.get(ip) ?? 1) - 1;
        if (count <= 0) socketsPerIp.delete(ip);
        else socketsPerIp.set(ip, count);
      });
      attach(ws, room);
    });
  });

  // ------------------------------------------------------------- connection

  function attach(ws: WS, room: Room): void {
    let seat: Seat | null = null;
    let joined = false;
    let windowStartedAt = Date.now();
    let budget = 60;

    const joinTimer = setTimeout(() => {
      if (!joined) ws.close(4003, "join-timeout");
    }, 5000);
    joinTimer.unref?.();

    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        ws.close(4009, "text-frames-only");
        return;
      }

      const now = Date.now();
      if (now - windowStartedAt > 1000) {
        windowStartedAt = now;
        budget = 60;
      }
      budget -= 1;
      if (budget < 0) {
        ws.close(4008, "slow-down");
        return;
      }

      const raw = data.toString();
      if (raw.length > 2048) {
        ws.close(4009, "message-too-large");
        return;
      }

      const message = parseClientMessage(raw);
      if (!message) {
        send(ws, { t: "error", code: "bad-message", message: "could not parse that" });
        return;
      }

      if (!joined) {
        if (message.t !== "join") {
          ws.close(4009, "join-first");
          return;
        }
        if (message.v !== PROTOCOL) {
          send(ws, { t: "error", code: "update", message: "reload the page" });
          ws.close(4006, "update");
          return;
        }
        const result = room.join(ws, message.name, message.token);
        if (!result.ok || !result.seat || !result.token) {
          send(ws, {
            t: "error",
            code: result.error ?? "join-failed",
            message: result.error ?? "could not join",
          });
          ws.close(4004, result.error ?? "join-failed");
          return;
        }
        joined = true;
        seat = result.seat;
        clearTimeout(joinTimer);
        send(ws, { t: "welcome", code: room.code, seat: result.seat, token: result.token });
        room.push();
        return;
      }

      if (seat) room.handle(seat, message);
    });

    ws.on("close", () => {
      clearTimeout(joinTimer);
      if (joined && seat) room.dropSocket(seat, ws);
    });

    ws.on("error", () => {
      /* a close event follows */
    });
  }

  // ------------------------------------------------------------------ sweeper

  const sweeper = setInterval(() => {
    const now = Date.now();
    roomLimiter.sweep();
    for (const [code, room] of rooms) {
      if (room.hasNoSockets() && now - room.lastActivity > roomTtlMs) {
        room.destroy();
        rooms.delete(code);
      }
    }
  }, SWEEP_MS);
  sweeper.unref?.();

  httpServer.headersTimeout = 10_000;
  httpServer.requestTimeout = 10_000;
  httpServer.keepAliveTimeout = 5_000;
  httpServer.maxHeadersCount = 60;
  httpServer.on("clientError", (_error, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  });

  const port = opts.port ?? 8787;
  const host = opts.host ?? "127.0.0.1";
  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once("error", rejectListen);
    httpServer.listen(port, host, () => {
      httpServer.removeListener("error", rejectListen);
      resolveListen();
    });
  });

  const address = httpServer.address();
  const boundPort = typeof address === "object" && address ? address.port : port;

  return {
    port: boundPort,
    url: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${boundPort}`,
    rooms,
    close: async () => {
      clearInterval(sweeper);
      for (const room of rooms.values()) room.destroy();
      rooms.clear();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolveClose) => wss.close(() => resolveClose()));
      await new Promise<void>((resolveClose) => httpServer.close(() => resolveClose()));
    },
  };
}
