/**
 * A second seat for manual testing and demos: joins an existing room and
 * plays it with the same memory bot the simulations use.
 *
 *   npx tsx apps/server/src/cli/join-bot.ts --room ABCDE --name sari --rps scissors
 */
import { MemoryBot, mulberry32, type ClientView, type RpsPick } from "@lol/engine";
import { WebSocket } from "ws";
import { PROTOCOL, type ServerMessage } from "../protocol.js";

const arg = (name: string, fallback?: string): string | undefined => {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : fallback;
};

const room = (arg("room") ?? "").toUpperCase();
const name = arg("name") ?? "bot";
const url = arg("url") ?? "ws://127.0.0.1:8787";
const fixedRps = arg("rps") as RpsPick | undefined;

if (!/^[A-Z0-9]{5}$/.test(room)) {
  console.error("usage: join-bot.ts --room ABCDE [--name sari] [--url ws://127.0.0.1:8787] [--rps rock]");
  process.exit(1);
}

const bot = new MemoryBot("B", mulberry32(Number(process.env.BOT_SEED ?? 77)));
let step = "";
let seat = "B";

const ws = new WebSocket(`${url}/ws/room/${room}`);

ws.on("open", () => {
  ws.send(JSON.stringify({ t: "join", name, v: PROTOCOL }));
});

ws.on("message", (data) => {
  const message = JSON.parse(data.toString()) as ServerMessage;
  if (message.t === "welcome") {
    seat = message.seat;
    console.log(`[bot] seated ${message.seat} in ${room}`);
    return;
  }
  if (message.t === "error") {
    console.error(`[bot] ${message.code}: ${message.message}`);
    return;
  }
  if (message.t !== "state") return;

  const view: ClientView = message.view;
  bot.observe(view);

  if (view.phase === "over") {
    console.log(`[bot] over — winner ${view.winner}`);
    step = "over";
    return;
  }

  if (view.phase === "placement") {
    const placed = view.self.strawmen?.length ?? 0;
    if (placed < 5 && step !== `place:${placed}`) {
      step = `place:${placed}`;
      ws.send(JSON.stringify({ t: "place", ...bot.placement(placed, view.self.strawmen ?? []) }));
    } else if (placed === 5 && !view.self.ready && step !== "ready") {
      step = "ready";
      ws.send(JSON.stringify({ t: "ready", ready: true }));
    }
    return;
  }

  if (view.phase === "rps") {
    const key = `rps:${view.rpsRound}`;
    if (view.self.rpsPick === null && step !== key) {
      step = key;
      ws.send(JSON.stringify({ t: "rps", pick: fixedRps ?? bot.chooseRps() }));
    }
    return;
  }

  if (view.phase === "turn" && view.turn === seat) {
    const key = `${view.turn}:${view.self.lives}:${view.opponent.lives}`;
    if (view.dot === null && step !== `dot:${key}`) {
      step = `dot:${key}`;
      ws.send(JSON.stringify({ t: "dot", ...(bot.aim() ?? bot.blindShot()) }));
    } else if (view.dot !== null && step !== `fold:${key}`) {
      step = `fold:${key}`;
      ws.send(JSON.stringify({ t: "fold" }));
    }
  }
});

ws.on("close", () => console.log("[bot] socket closed"));
ws.on("error", (error) => console.error("[bot] socket error", error.message));
