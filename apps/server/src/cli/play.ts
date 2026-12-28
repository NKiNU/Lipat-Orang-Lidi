/**
 * M2 demo: boots a real server, creates a room over HTTP, connects two
 * WebSocket clients and plays a full match. Everything goes through the wire
 * protocol — nothing reaches into the room directly.
 *
 *   npm run play
 */
import { MemoryBot, mulberry32, type ClientView, type Seat } from "@lol/engine";
import { WebSocket } from "ws";
import { PROTOCOL, type ServerMessage } from "../protocol.js";
import { startServer } from "../server.js";

class Player {
  seat: Seat | null = null;
  token: string | null = null;
  view: ClientView | null = null;

  constructor(
    readonly ws: WebSocket,
    readonly name: string,
    readonly bot: MemoryBot,
    private readonly onView?: (view: ClientView) => void,
  ) {
    ws.on("message", (data) => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      if (message.t === "welcome") {
        this.seat = message.seat;
        this.token = message.token;
      } else if (message.t === "state") {
        this.view = message.view;
        this.bot.observe(message.view);
        this.act();
        this.onView?.(message.view);
      } else if (message.t === "error") {
        console.error(`[${this.name}] ${message.code}: ${message.message}`);
      }
    });
  }

  send(message: unknown): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  private step = "";

  private act(): void {
    const view = this.view;
    if (!view || !this.seat) return;

    if (view.phase === "placement") {
      const placed = view.self.strawmen?.length ?? 0;
      if (placed < 5 && this.step !== `place:${placed}`) {
        this.step = `place:${placed}`;
        this.send({ t: "place", ...this.bot.placement(placed, view.self.strawmen ?? []) });
      } else if (placed === 5 && !view.self.ready && this.step !== "ready") {
        this.step = "ready";
        this.send({ t: "ready", ready: true });
      }
      return;
    }

    if (view.phase === "rps") {
      const key = `rps:${view.rpsRound}`;
      if (view.self.rpsPick === null && this.step !== key) {
        this.step = key;
        this.send({ t: "rps", pick: this.bot.chooseRps() });
      }
      return;
    }

    if (view.phase === "turn" && view.turn === this.seat) {
      const key = `${view.phase}:${view.turn}:${view.rpsRound}`;
      if (view.dot === null && this.step !== `dot:${key}`) {
        this.step = `dot:${key}`;
        this.send({ t: "dot", ...(this.bot.aim() ?? this.bot.blindShot()) });
      } else if (view.dot !== null && this.step !== `fold:${key}`) {
        this.step = `fold:${key}`;
        this.send({ t: "fold" });
      }
    }
  }
}

const waitOpen = (socket: WebSocket): Promise<void> =>
  new Promise((resolve, reject) => {
    if (socket.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });

async function main(): Promise<void> {
  const server = await startServer({ port: 0, speed: 20, rng: mulberry32(9) });
  const created = await fetch(`${server.url}/api/rooms`, { method: "POST" });
  const { code } = (await created.json()) as { code: string };
  const wsBase = server.url.replace("http", "ws");

  console.log(`room ${code} · ${server.url}`);
  console.log(`alpha = seat A · beta = seat B\n`);

  const a = new WebSocket(`${wsBase}/ws/room/${code}`);
  const b = new WebSocket(`${wsBase}/ws/room/${code}`);
  await Promise.all([waitOpen(a), waitOpen(b)]);

  let turns = 0;
  let lastPhase = "";
  let lastShotKey = "";

  const alpha = new Player(a, "alpha", new MemoryBot("A", mulberry32(31)), (view) => {
    if (view.phase !== lastPhase) {
      lastPhase = view.phase;
      console.log(`phase  ${view.phase}${view.phase === "over" ? ` — winner ${view.winner}` : ""}`);
    }
    if (view.phase === "reveal" && view.lastShot) {
      const shot = view.lastShot;
      const key = `${shot.by}:${shot.dot?.x}:${shot.dot?.y}:${shot.targetId}`;
      if (key !== lastShotKey) {
        lastShotKey = key;
        turns += 1;
        const aLives = view.you === "A" ? view.self.lives : view.opponent.lives;
        const bLives = view.you === "A" ? view.opponent.lives : view.self.lives;
        console.log(
          `turn ${String(turns).padStart(2)}  ${shot.by}  ` +
            `${shot.reason === "timeout" ? "TIMEOUT" : shot.hit ? "HIT " + shot.targetId : "MISS"}` +
            `  A ${aLives} · B ${bLives}`,
        );
      }
    }
  });
  const beta = new Player(b, "beta", new MemoryBot("B", mulberry32(32)));

  a.send(JSON.stringify({ t: "join", name: "alpha", v: PROTOCOL }));
  b.send(JSON.stringify({ t: "join", name: "beta", v: PROTOCOL }));

  const deadline = Date.now() + 30_000;
  while (alpha.view?.phase !== "over" && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  if (alpha.view?.phase !== "over") {
    console.error("match did not finish in time");
    await server.close();
    process.exit(1);
  }

  console.log(`\nframes: ${turns} shots · both seats connected`);
  console.log(`tokens: alpha ${alpha.token ? "issued" : "missing"} · beta ${beta.token ? "issued" : "missing"}`);
  a.close();
  b.close();
  await server.close();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
