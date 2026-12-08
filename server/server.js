const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT) || 3000;
const GRID = 25;
const MAX_PLAYERS = 16;
const MAX_SEGMENTS = 96;
const SNAPSHOT_MS = 50; // 20 broadcasts per second
const STALE_MS = 12000;
const MIN_STATE_GAP_MS = 12; // ignores floods, while allowing 20 Hz clients

// Set CLIENT_ORIGIN in Render to your GitHub Pages URL once everything works.
// A comma-separated list is supported (for example localhost + production).
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "*";
const allowedOrigins = CLIENT_ORIGIN.trim() === "*"
  ? "*"
  : CLIENT_ORIGIN.split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

const players = new Map();

// CORS protects the polling transport, while allowRequest also checks the
// WebSocket handshake. Non-browser clients (no Origin header) are allowed;
// this is an origin boundary, not authentication or anti-cheat.
function originAllowed(req) {
  if (allowedOrigins === "*") return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  return allowedOrigins.includes(origin);
}

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
  allowRequest: (req, callback) => {
    callback(null, originAllowed(req));
  },
  maxHttpBufferSize: 1e5,
  pingInterval: 25000,
  pingTimeout: 20000,
});

app.get("/", (req, res) => {
  res.type("text/plain").send(`SNAKE 3D relay is running. ${players.size} snake(s) online.`);
});

app.get("/health", (req, res) => {
  res.json({ ok: true, players: players.size, uptime: process.uptime() });
});

const PALETTES = new Set([
  "classic", "emerald", "royal", "grape", "lava", "candy", "gold",
]);

// A few fallback lanes, used only if a client's first payload is malformed.
const SPAWNS = [
  { x: 12, z: 19, dir: { x: 0, z: -1 } },
  { x: 5, z: 12, dir: { x: 1, z: 0 } },
  { x: 19, z: 12, dir: { x: -1, z: 0 } },
  { x: 12, z: 5, dir: { x: 0, z: 1 } },
  { x: 5, z: 5, dir: { x: 1, z: 0 } },
  { x: 19, z: 19, dir: { x: -1, z: 0 } },
];

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeSnake(rawSnake) {
  if (!Array.isArray(rawSnake)) return [];
  const snake = [];
  const limit = Math.min(rawSnake.length, MAX_SEGMENTS);
  for (let i = 0; i < limit; i++) {
    const cell = rawSnake[i];
    if (!cell || typeof cell !== "object") break;
    const x = clampInt(cell.x, 0, GRID - 1, -1);
    const z = clampInt(cell.z, 0, GRID - 1, -1);
    if (x < 0 || z < 0) break;
    snake.push({ x, z });
  }
  return snake;
}

function sanitizeDir(rawDir) {
  if (!rawDir || typeof rawDir !== "object") return { x: 0, z: -1 };
  const x = Math.sign(Number(rawDir.x) || 0);
  const z = Math.sign(Number(rawDir.z) || 0);
  if ((x === 0) === (z === 0)) return { x: 0, z: -1 };
  return { x, z };
}

function makeSpawnSnake(spawn) {
  const snake = [];
  for (let i = 0; i < 5; i++) {
    snake.push({
      x: Math.min(GRID - 1, Math.max(0, spawn.x - spawn.dir.x * i)),
      z: Math.min(GRID - 1, Math.max(0, spawn.z - spawn.dir.z * i)),
    });
  }
  return snake;
}

function createPlayer(id) {
  const spawn = SPAWNS[players.size % SPAWNS.length];
  return {
    id,
    snake: makeSpawnSnake(spawn),
    dir: { ...spawn.dir },
    score: 0,
    boosting: false,
    palette: "classic",
    stepDuration: 0.172,
    alive: true,
    lastStateAt: 0,
    updatedAt: Date.now(),
  };
}

function publicPlayer(player) {
  return {
    snake: player.snake,
    dir: player.dir,
    score: player.score,
    boosting: player.boosting,
    palette: player.palette,
    stepDuration: player.stepDuration,
    alive: player.alive,
  };
}

function rejectFull(socket) {
  if (socket._fullRejected) return;
  socket._fullRejected = true;
  socket.emit("server-full", { maxPlayers: MAX_PLAYERS });
  // Give the tiny event a moment to leave before closing the transport.
  setTimeout(() => socket.disconnect(true), 250);
}

function broadcastState() {
  const snapshot = {};
  for (const [id, player] of players) {
    snapshot[id] = publicPlayer(player);
  }
  io.emit("state", snapshot);
}

io.on("connection", (socket) => {
  if (players.size >= MAX_PLAYERS) {
    rejectFull(socket);
    return;
  }

  // Players are added when their first "state" arrives, not when the socket
  // connects, so people sitting on the title screen do not appear in a run.
  socket.emit("welcome", {
    id: socket.id,
    grid: GRID,
    snapshotMs: SNAPSHOT_MS,
    players: players.size,
  });

  socket.on("state", (payload) => {
    if (socket._fullRejected) return;
    if (!payload || typeof payload !== "object") return;

    // A client may have sent "leave" from the title screen and then started
    // another run without reconnecting, so re-admit it on the next snapshot.
    let player = players.get(socket.id);
    if (!player) {
      if (players.size >= MAX_PLAYERS) {
        rejectFull(socket);
        return;
      }
      player = createPlayer(socket.id);
      players.set(socket.id, player);
    }

    const now = Date.now();
    if (now - player.lastStateAt < MIN_STATE_GAP_MS) return;
    player.lastStateAt = now;

    const snake = sanitizeSnake(payload.snake);
    if (!snake.length) return;

    player.snake = snake;
    player.dir = sanitizeDir(payload.dir);
    player.score = clampInt(payload.score, 0, 9999999, player.score);
    player.boosting = Boolean(payload.boosting);
    player.palette = PALETTES.has(payload.palette) ? payload.palette : "classic";
    player.stepDuration = Math.min(
      1,
      Math.max(0.05, Number(payload.stepDuration) || player.stepDuration)
    );
    player.alive = payload.alive !== false;
    player.updatedAt = now;
  });

  // The client sends this when it returns to the title screen, so it does not
  // linger in other players' games as a frozen snake.
  socket.on("leave", () => {
    players.delete(socket.id);
  });

  socket.on("disconnect", () => {
    players.delete(socket.id);
  });
});

// Broadcast every player's snake 20 times per second, exactly like the
// movement relay in the blueprint (but with the full snake body).
setInterval(broadcastState, SNAPSHOT_MS);

// Drop clients that stopped reporting in (lost network, sleeping laptop,
// or a tab that was closed without a clean disconnect).
setInterval(() => {
  const now = Date.now();
  for (const [id, player] of players) {
    if (now - player.updatedAt > STALE_MS) players.delete(id);
  }
}, 2000);

server.listen(PORT, () => {
  console.log(`SNAKE 3D relay running on port ${PORT}`);
});
