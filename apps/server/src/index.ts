import { startServer } from "./server.js";

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";
const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",")
  .map((s) => s.trim())
  .filter(Boolean);

startServer({ port, host, ...(allowedOrigins?.length ? { allowedOrigins } : {}) })
  .then((handle) => {
    console.log(`[lipat] listening on ${handle.url} — rooms live in memory`);
    const shutdown = async (signal: string): Promise<void> => {
      console.log(`[lipat] ${signal}, closing`);
      await handle.close();
      process.exit(0);
    };
    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));
  })
  .catch((error: unknown) => {
    console.error("[lipat] failed to start", error);
    process.exit(1);
  });
