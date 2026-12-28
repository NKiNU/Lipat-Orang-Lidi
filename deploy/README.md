# Running it publicly

The game is served by one Node process on `127.0.0.1:8787`, reached only through a
Cloudflare Tunnel. Nothing listens on a public interface.

## Services

| Unit | What it does |
|---|---|
| `lipat.service` | Builds nothing; runs `apps/server/src/index.ts` with tsx, serves `apps/web/dist`, the API and the WebSocket. `User=debian`, `ProtectSystem=strict`, `ProtectHome=read-only`, `NoNewPrivileges`, empty capability set, `MemoryMax=512M`. |
| `cloudflared-lipat.service` | Account-less quick tunnel to `http://127.0.0.1:8787`. `NoNewPrivileges`, `ProtectSystem=strict`, `CapabilityBoundingSet=` empty. |

```bash
systemctl status lipat cloudflared-lipat
journalctl -u lipat -f
journalctl -u cloudflared-lipat -f
sudo systemctl restart lipat
```

The public hostname is printed by cloudflared at startup:

```bash
sudo journalctl -u cloudflared-lipat --no-pager | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1
```

## Updating the game

```bash
cd /home/debian/lipat-orang-lidi
npm ci
npm test
npm run build:web
sudo systemctl restart lipat
```

`lipat` reads `apps/web/dist` per request, so a rebuild alone is usually enough;
restart when server code changes.

## What is exposed

- Only `http://127.0.0.1:8787` through the tunnel. The Java service on `:8080`,
  Postgres, Docker and anything else on the host are **not** routed.
- No inbound firewall port is opened for the game or the tunnel; cloudflared dials
  out to Cloudflare over QUIC.

## Hardening in the app

- Loopback bind by default (`HOST=127.0.0.1`).
- Same-origin check on `POST /api/rooms` and on WebSocket upgrades.
- Per-IP limits: 8 rooms/minute, 10 sockets; global caps: 300 rooms, 500 sockets.
- 4 KB WebSocket frames, 60 messages/s per socket, 5 s join timeout.
- 10 s HTTP header/request timeouts, 60 headers max.
- Static files resolved under `apps/web/dist` with a traversal guard; `%`-encoded
  paths rejected.
- CSP, `nosniff`, `DENY` framing, no-referrer, permissions policy, COOP.
- No source maps in the production build.

## Caveats

- **Quick tunnels are ephemeral.** The hostname changes whenever the service
  restarts. For a permanent address, create a named tunnel on a domain you own
  (`cloudflared tunnel create`, DNS route, `credentials-file`) and point the unit
  at it.
- **The game itself has no login.** Anyone with the link can open a room. If you
  want it private, put Cloudflare Access in front of the hostname (email one-time
  PIN or Google login) — that needs the named-tunnel setup above.
- Quick tunnels carry no uptime guarantee and are rate-limited by Cloudflare.
