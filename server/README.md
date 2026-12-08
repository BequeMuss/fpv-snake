# SNAKE 3D — multiplayer relay

A tiny Node.js + Socket.io relay for the SNAKE 3D client. It does not simulate
the game. Each browser keeps its own 0-ping local snake and publishes a
snapshot 20 times per second; the server broadcasts everyone's latest snake
back to the group.

## Run locally

```powershell
cd server
npm install
npm start
```

The relay listens on <http://localhost:3000>. If the client is served from
`localhost` and `config.js` has no `serverUrl`, it connects to that port
automatically.

Health check: <http://localhost:3000/health>

## Deploy to Render

1. Push this folder to GitHub (it can live in its own repo, or keep it inside
   the game repo as `server/`).
2. On Render: **New + → Web Service**, pick the repo.
3. If the server is in a subfolder, set **Root Directory** to `server`.
4. Runtime: **Node**. Build command: `npm install`. Start command: `npm start`.
5. Region: **Frankfurt (EU Central)**. Plan: **Free** is fine.
6. Create the service and copy its URL, e.g.
   `https://fpv-snake-server.onrender.com`.
7. Paste that URL into `config.js` in the game client:

   ```js
   window.SNAKE_CONFIG = {
     serverUrl: "https://fpv-snake-server.onrender.com",
   };
   ```

Render's free plan sleeps after a period of inactivity. The first visitor may
need to wait ~30–60 seconds while the status shows `WAKING SERVER…`; the
Socket.io client keeps retrying automatically.

## Lock down CORS (recommended after testing)

The relay allows every origin by default so the first test is painless. Once
two browser tabs work, set a Render environment variable:

```text
CLIENT_ORIGIN=https://YOUR-USERNAME.github.io
```

`CLIENT_ORIGIN` also accepts a comma-separated list, which is useful when you
want local development and GitHub Pages at the same time:

```text
CLIENT_ORIGIN=https://YOUR-USERNAME.github.io,http://localhost:8123
```

Redeploy and the server will reject other websites. The check covers both
polling and the WebSocket handshake. It is still an origin boundary, not
authentication — do not treat it as anti-cheat.

## Message protocol

| Event | Direction | Payload |
| --- | --- | --- |
| `state` | client → server | `{ snake, dir, score, boosting, palette, stepDuration, alive }` |
| `state` | server → client | `{ [socketId]: { snake, dir, score, boosting, palette, stepDuration, alive } }` |
| `leave` | client → server | removes the snake immediately (title screen / game over) |

The server clamps every cell to the 25×25 board, caps each body at 96
segments, ignores message floods, and removes players that stop updating for
12 seconds.

## Limitations

Only snake movement, colors, scores, and alive state are shared. Fruit, combo,
and collisions are still simulated locally in each browser, matching the
"movement relay" stage of the blueprint. Shared fruit, collisions between
snakes, and lobbies are the next gameplay layer.
