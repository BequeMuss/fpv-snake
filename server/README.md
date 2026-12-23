# SNAKE 3D — multiplayer relay

A tiny Node.js + Socket.io relay for the SNAKE 3D client. It does not simulate
snakes. Each browser keeps its own 0-ping local snake and publishes a snapshot
20 times per second; the server broadcasts everyone's latest snake back to the
group. The relay does own the shared fruit and the lobby-wide map settings, so
every player races for the same fruit on the same board.

## Rooms and invite links

Every socket joins one room at handshake time via `auth.room` (or the
`?room=CODE` query fallback). Codes are sanitized to uppercase A-Z / 0-9, 2-8
characters; anything missing or invalid falls back to the public room `MAIN`.

- Each room owns its own `players`, `fruits`, `nextFruitId`, `lobby`, and
  `worldRev`, and broadcasts on its own `room:CODE` Socket.IO channel.
- Capacity is 16 active players per room (`MAX_PLAYERS`). Players are added on
  their first `state` snapshot, so title-screen lurkers do not take a slot.
- `MAX_ROOMS = 200` live invite rooms; when full, the oldest empty rooms are
  pruned first. If there is still no headroom, a new invite code falls back to
  `MAIN` rather than failing.
- Empty invite rooms are kept for `ROOM_TTL_MS` (5 minutes) so a friend can
  reconnect, then deleted. `MAIN` is created on boot and never pruned.
- `welcome` includes `room: CODE`, and every broadcast `state` carries a
  `room` field so clients can tell a room-aware relay from an older one.

## Run locally

```powershell
cd server
npm install
npm start
```

The relay listens on <http://localhost:3000>. If the client is served from
`localhost` and `config.js` has no `serverUrl`, it connects to that port
automatically.

Health check: <http://localhost:3000/health> returns
`{ ok, players, rooms, lobby, fruits, uptime }`, where `players` is the total
across rooms, `rooms` is the live room count, and `lobby` / `fruits` describe
the public `MAIN` room.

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
| handshake | client → server | `auth.room` (invite code, empty / `MAIN` = public lobby) |
| `welcome` | server → client | `{ id, room, grid, lobby, snapshotMs, players }` |
| `state` | client → server | `{ snake, dir, score, name?, boosting, palette, stepDuration, alive }` |
| `state` | server → client | `{ room, players: { [socketId]: { name, snake, dir, score, boosting, palette, stepDuration, alive } }, fruits, lobby, rev }` |
| `lobby` | client → server | `{ mapSize?, fruitCount? }` |
| `lobby` | server → client | `{ mapSize, fruitCount }` |
| `lobby-locked` | server → client | `{ lobby }` when a map resize is refused because a run is in progress |
| `eat` | client → server | `{ fruitId }` — the relay removes that fruit for everyone in the room and spawns a new one |
| `leave` | client → server | removes the snake from its room immediately (title screen / game over) |

`lobby`, `lobby-locked`, `eat`, `leave`, and `state` broadcasts are all scoped
to the sender's room, so the public lobby and every invite room have completely
separate boards and ladders. New players start on evenly spread spawn lanes;
clients without a room-aware relay ignore the room bar and keep the public
lobby.

The relay is authoritative for the shared fruit and for the lobby's map size
and fruit count. It clamps every cell to the current map size, caps each body
at 96 segments, ignores message floods, and removes players that stop updating
for 12 seconds. `state` snapshots also report their `room` code.

`fruits` is a list of `{ id, x, z, kind }`. The relay removes a fruit when a
client reports it with `eat` (after a small proximity sanity check against that
client's published head) and immediately fills the board back up to
`fruitCount`.

`name` is an optional display name, sanitized (control characters stripped,
whitespace collapsed, capped at 12 characters) and defaulted to `SNAKE`. An
older relay that omits it still works; clients fall back to the default name.

The map can be changed only while no snake is active, because resizing
mid-run could leave bodies outside the board. Fruit count can change at any
time.
