import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { mulberry32, type ClientView, type Seat } from "@lol/engine";
import { PROTOCOL, type ServerMessage } from "../src/protocol.js";
import { startServer, type ServerHandle } from "../src/server.js";

const A_SPOTS = [
  { x: 100, y: 100 },
  { x: 220, y: 100 },
  { x: 340, y: 100 },
  { x: 100, y: 300 },
  { x: 220, y: 300 },
];
const B_SPOTS = A_SPOTS.map((p) => ({ x: p.x + 500, y: p.y }));

interface Waiter {
  pred: (view: ClientView) => boolean;
  resolve: (view: ClientView) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

class Client {
  seat: Seat | null = null;
  token: string | null = null;
  view: ClientView | null = null;
  seen: ClientView[] = [];
  errors: Array<{ code: string; message: string }> = [];
  onView?: (view: ClientView) => void;
  private waiters: Waiter[] = [];

  constructor(
    readonly ws: WebSocket,
    readonly name: string,
  ) {
    ws.on("message", (data) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(data.toString()) as ServerMessage;
      } catch {
        return;
      }
      if (message.t === "welcome") {
        this.seat = message.seat;
        this.token = message.token;
      } else if (message.t === "state") {
        this.view = message.view;
        this.seen.push(message.view);
        this.flush();
        this.onView?.(message.view);
      } else if (message.t === "error") {
        this.errors.push({ code: message.code, message: message.message });
      }
    });
  }

  static async open(baseUrl: string, code: string, name: string, token?: string): Promise<Client> {
    const url = `${baseUrl.replace("http", "ws")}/ws/room/${code}${
      token ? `?token=${encodeURIComponent(token)}` : ""
    }`;
    const socket = new WebSocket(url);
    const client = new Client(socket, name);

    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    });

    socket.send(JSON.stringify({ t: "join", name, v: PROTOCOL, ...(token ? { token } : {}) }));

    const deadline = Date.now() + 2000;
    while (!client.token && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    if (!client.token) throw new Error(`${name}: no welcome`);
    return client;
  }

  send(message: unknown): void {
    this.ws.send(JSON.stringify(message));
  }

  waitState(pred: (view: ClientView) => boolean, ms = 3000): Promise<ClientView> {
    if (this.view && pred(this.view)) return Promise.resolve(this.view);
    return new Promise<ClientView>((resolve, reject) => {
      const waiter: Waiter = {
        pred,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== waiter);
          reject(new Error(`${this.name}: timeout waiting for state, last=${this.view?.phase}`));
        }, ms),
      };
      this.waiters.push(waiter);
    });
  }

  close(): void {
    this.ws.close();
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("client closed"));
    }
    this.waiters = [];
  }

  private flush(): void {
    const view = this.view;
    if (!view) return;
    for (const waiter of [...this.waiters]) {
      if (!waiter.pred(view)) continue;
      clearTimeout(waiter.timer);
      this.waiters = this.waiters.filter((w) => w !== waiter);
      waiter.resolve(view);
    }
  }
}

let server: ServerHandle;
let code: string;

const roomCode = async (handle: ServerHandle): Promise<string> => {
  const response = await fetch(`${handle.url}/api/rooms`, { method: "POST" });
  const body = (await response.json()) as { code: string };
  return body.code;
};

const placeAll = (client: Client, spots: Array<{ x: number; y: number }>): void => {
  for (const spot of spots) {
    client.send({ t: "place", x: spot.x, y: spot.y });
  }
};

async function startMatch(a: Client, b: Client): Promise<ClientView> {
  placeAll(a, A_SPOTS);
  a.send({ t: "ready", ready: true });
  placeAll(b, B_SPOTS);
  b.send({ t: "ready", ready: true });

  await a.waitState((v) => v.phase === "rps", 6000);
  a.send({ t: "rps", pick: "rock" });
  b.send({ t: "rps", pick: "scissors" });
  return a.waitState((v) => v.phase === "turn", 4000);
}

beforeEach(async () => {
  server = await startServer({ port: 0, speed: 50, graceMs: 1000, rng: mulberry32(4) });
  code = await roomCode(server);
});

afterEach(async () => {
  await server.close();
});

describe("rooms over the wire", () => {
  it("plays a complete match and hides the opponent while marking", async () => {
    const a = await Client.open(server.url, code, "alpha");
    const b = await Client.open(server.url, code, "beta");

    const turn = await startMatch(a, b);
    expect(turn.turn).toBe("A");
    expect(turn.opponent.strawmen).toBeNull();
    expect(JSON.stringify(turn)).not.toContain('"B1"');

    for (let hit = 0; hit < 5; hit++) {
      const target = B_SPOTS[hit]!;
      a.send({ t: "dot", x: 1000 - target.x, y: target.y });
      await a.waitState((v) => v.phase === "turn" && v.dot !== null, 2000);
      a.send({ t: "fold" });

      const reveal = await a.waitState((v) => v.phase === "reveal", 2000);
      expect(reveal.lastShot?.hit).toBe(true);
      // The shooter gets the target half back on the reveal.
      expect(reveal.opponent.strawmen).not.toBeNull();

      if (hit < 4) {
        await a.waitState((v) => v.phase === "turn" && v.turn === "B", 3000);
        // B idles, so its turn times out and the turn comes back to A.
        const back = await a.waitState(
          (v) => v.phase === "turn" && v.turn === "A",
          4000,
        );
        expect(back.turn).toBe("A");
      }
    }

    const over = await a.waitState((v) => v.phase === "over", 4000);
    expect(over.winner).toBe("A");
    expect(over.opponent.lives).toBe(0);
    // Everything is public once the match ends.
    expect(over.opponent.strawmen).not.toBeNull();

    a.close();
    b.close();
  }, 30_000);

  it("shows both layouts for the memorise phase, then covers them", async () => {
    const a = await Client.open(server.url, code, "alpha");
    const b = await Client.open(server.url, code, "beta");

    placeAll(a, A_SPOTS);
    a.send({ t: "ready", ready: true });
    placeAll(b, B_SPOTS);
    b.send({ t: "ready", ready: true });

    const memorise = await a.waitState((v) => v.phase === "memorise", 5000);
    expect(memorise.opponent.strawmen).toHaveLength(5);
    expect(memorise.self.strawmen).toHaveLength(5);

    const rps = await a.waitState((v) => v.phase === "rps", 4000);
    expect(rps.opponent.strawmen).toBeNull();

    a.close();
    b.close();
  }, 15_000);

  it("refuses a third player", async () => {
    const a = await Client.open(server.url, code, "alpha");
    const b = await Client.open(server.url, code, "beta");

    const socket = new WebSocket(`${server.url.replace("http", "ws")}/ws/room/${code}`);
    const status = await new Promise<number>((resolve) => {
      socket.on("unexpected-response", (_req, response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      socket.on("open", () => resolve(0));
      socket.on("error", () => resolve(-1));
    });

    expect(status).toBe(409);
    a.close();
    b.close();
  }, 10_000);

  it("keeps the seat when a player reconnects with the token", async () => {
    const a = await Client.open(server.url, code, "alpha");
    await Client.open(server.url, code, "beta");
    const token = a.token;
    expect(token).toBeTruthy();

    a.close();
    await new Promise((resolve) => setTimeout(resolve, 100));

    const again = await Client.open(server.url, code, "alpha", token ?? undefined);
    expect(again.seat).toBe("A");

    again.close();
  }, 10_000);

  it("rejects an illegal dot without changing state", async () => {
    const a = await Client.open(server.url, code, "alpha");
    const b = await Client.open(server.url, code, "beta");
    await startMatch(a, b);

    a.send({ t: "dot", x: 700, y: 300 });
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(a.errors.map((e) => e.code)).toContain("dot");
    expect(a.view?.dot).toBeNull();

    a.send({ t: "dot", x: 300, y: 300 });
    const placed = await a.waitState((v) => v.dot !== null, 2000);
    expect(placed.dot).toEqual({ x: 300, y: 300 });

    a.close();
    b.close();
  }, 15_000);

  it("seats a computer that plays back", async () => {
    const created = await fetch(`${server.url}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "cpu", difficulty: "normal" }),
    });
    const { code: cpuCode } = (await created.json()) as { code: string };

    const a = await Client.open(server.url, cpuCode, "kin");
    expect(a.view?.opponent.seat).toBe("B");

    // The human side plays itself through the test.
    let step = "";
    a.onView = (view) => {
      if (view.phase === "rps" && view.self.rpsPick === null && step !== `rps:${view.rpsRound}`) {
        step = `rps:${view.rpsRound}`;
        a.send({ t: "rps", pick: "rock" });
      }
      if (view.phase === "turn" && view.turn === "A") {
        const key = `${view.rpsRound}:${view.self.lives}:${view.opponent.lives}`;
        if (view.dot === null && step !== `dot:${key}`) {
          step = `dot:${key}`;
          a.send({ t: "dot", x: 120, y: 600 });
        } else if (view.dot !== null && step !== `fold:${key}`) {
          step = `fold:${key}`;
          a.send({ t: "fold" });
        }
      }
    };

    placeAll(a, A_SPOTS);
    a.send({ t: "ready", ready: true });

    const memorise = await a.waitState((v) => v.phase === "memorise", 15_000);
    expect(memorise.opponent.strawmen).toHaveLength(5);

    // The computer takes its turn on its own, without a socket.
    const cpuShot = await a.waitState(
      (v) => v.phase === "reveal" && v.lastShot?.by === "B",
      20_000,
    );
    expect(cpuShot.lastShot?.by).toBe("B");
    expect(cpuShot.lastShot?.reason).toBe("commit");

    a.close();
  }, 30_000);

  it("will not seat a second human in a computer room", async () => {
    const created = await fetch(`${server.url}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "cpu" }),
    });
    const { code: cpuCode } = (await created.json()) as { code: string };
    const a = await Client.open(server.url, cpuCode, "kin");

    const socket = new WebSocket(`${server.url.replace("http", "ws")}/ws/room/${cpuCode}`);
    const status = await new Promise<number>((resolve) => {
      socket.on("unexpected-response", (_req, response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      socket.on("open", () => resolve(0));
      socket.on("error", () => resolve(-1));
    });

    expect(status).toBe(409);
    a.close();
  }, 15_000);

  it("forfeits a player who stays disconnected, then allows a rematch", async () => {
    const a = await Client.open(server.url, code, "alpha");
    const b = await Client.open(server.url, code, "beta");
    const token = a.token;

    a.close();

    const over = await b.waitState((v) => v.phase === "over", 5000);
    expect(over.winner).toBe("B");

    const back = await Client.open(server.url, code, "alpha", token ?? undefined);
    expect(back.seat).toBe("A");

    back.send({ t: "rematch" });
    b.send({ t: "rematch" });
    const fresh = await back.waitState((v) => v.phase === "placement", 3000);
    expect(fresh.phase).toBe("placement");

    back.close();
    b.close();
  }, 15_000);
});
