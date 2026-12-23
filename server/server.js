const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT) || 3000;
const MAP_SIZES = [25, 35, 45];
const MAX_PLAYERS = 16;
const MAX_SEGMENTS = 96;
const START_LEN = 3;
const MAX_FRUITS = 5;
const SNAPSHOT_MS = 50; // 20 broadcasts per second
const STALE_MS = 12000;
const MIN_STATE_GAP_MS = 12; // ignores floods, while allowing 20 Hz clients
const NAME_MAX = 12;
const DEFAULT_NAME = "SNAKE";

// One shared lobby for everyone connected to this relay. The map size and the
// number of fruits are owned by the server so every browser plays the same
// board with the same fruit. Fruit themselves are server-authoritative: a
// client announces the fruit it ate and the relay removes it for everybody.
const lobby = {
  mapSize: MAP_SIZES[0],
  fruitCount: 3,
};

let fruits = [];
let nextFruitId = 1;
let worldRev = 0;

const FRUIT_KINDS = ["apple", "orange", "banana", "berry", "melon", "cherry"];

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
  res.json({
    ok: true,
    players: players.size,
    lobby: publicLobby(),
    fruits: fruits.length,
    uptime: process.uptime(),
  });
});

const PALETTES = new Set([
  "classic", "emerald", "royal", "grape", "lava", "candy", "gold",
]);

// A few fallback lanes, used only if a client's first payload is malformed.
const SPAWN_LANES = [
  { fx: 0.5, fz: 0.16, dir: { x: 0, z: -1 } },
  { fx: 0.16, fz: 0.5, dir: { x: 1, z: 0 } },
  { fx: 0.84, fz: 0.5, dir: { x: -1, z: 0 } },
  { fx: 0.5, fz: 0.84, dir: { x: 0, z: 1 } },
  { fx: 0.16, fz: 0.16, dir: { x: 1, z: 0 } },
  { fx: 0.84, fz: 0.84, dir: { x: -1, z: 0 } },
];

function spawnForSlot(slot) {
  const grid = lobby.mapSize;
  const lane = SPAWN_LANES[slot % SPAWN_LANES.length];
  return {
    x: clampInt(lane.fx * (grid - 1), 0, grid - 1, 0),
    z: clampInt(lane.fz * (grid - 1), 0, grid - 1, 0),
    dir: { ...lane.dir },
  };
}

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeSnake(rawSnake) {
  if (!Array.isArray(rawSnake)) return [];
  const grid = lobby.mapSize;
  const snake = [];
  const limit = Math.min(rawSnake.length, MAX_SEGMENTS);
  for (let i = 0; i < limit; i++) {
    const cell = rawSnake[i];
    if (!cell || typeof cell !== "object") break;
    const x = clampInt(cell.x, 0, grid - 1, -1);
    const z = clampInt(cell.z, 0, grid - 1, -1);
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

// Names are cosmetic and shown to everyone in the lobby, so strip control
// characters and cap the length like everything else clients send.
function sanitizeName(rawName) {
  if (typeof rawName !== "string") return "";
  return rawName
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX);
}

function makeSpawnSnake(spawn) {
  const grid = lobby.mapSize;
  const snake = [];
  for (let i = 0; i < START_LEN; i++) {
    snake.push({
      x: Math.min(grid - 1, Math.max(0, spawn.x - spawn.dir.x * i)),
      z: Math.min(grid - 1, Math.max(0, spawn.z - spawn.dir.z * i)),
    });
  }
  return snake;
}

function createPlayer(id) {
  const spawn = spawnForSlot(players.size);
  return {
    id,
    snake: makeSpawnSnake(spawn),
    dir: { ...spawn.dir },
    score: 0,
    boosting: false,
    palette: "classic",
    name: DEFAULT_NAME,
    stepDuration: 0.172,
    alive: true,
    lastStateAt: 0,
    updatedAt: Date.now(),
  };
}

function publicPlayer(player) {
  return {
    name: player.name,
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

function publicLobby() {
  return { mapSize: lobby.mapSize, fruitCount: lobby.fruitCount };
}

function fruitCellKey(x, z) {
  return z * lobby.mapSize + x;
}

function occupiedCells() {
  const occupied = new Set();
  for (const fruit of fruits) occupied.add(fruitCellKey(fruit.x, fruit.z));
  for (const player of players.values()) {
    for (const cell of player.snake) occupied.add(fruitCellKey(cell.x, cell.z));
  }
  return occupied;
}

function addFruit() {
  if (fruits.length >= Math.min(MAX_FRUITS, lobby.fruitCount)) return null;
  const grid = lobby.mapSize;
  const occupied = occupiedCells();
  const heads = [];
  for (const player of players.values()) {
    if (player.snake[0]) heads.push(player.snake[0]);
  }

  let cell = null;
  for (let tries = 0; tries < 600; tries++) {
    const x = (Math.random() * grid) | 0;
    const z = (Math.random() * grid) | 0;
    if (occupied.has(fruitCellKey(x, z))) continue;
    let tooClose = false;
    for (const head of heads) {
      if (Math.abs(head.x - x) + Math.abs(head.z - z) < 4) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    cell = { x, z };
    break;
  }
  if (!cell) {
    for (let i = 0; i < grid * grid; i++) {
      if (occupied.has(i)) continue;
      cell = { x: i % grid, z: (i / grid) | 0 };
      break;
    }
  }
  if (!cell) return null;

  const fruit = {
    id: nextFruitId++,
    x: cell.x,
    z: cell.z,
    kind: FRUIT_KINDS[(Math.random() * FRUIT_KINDS.length) | 0],
  };
  fruits.push(fruit);
  worldRev++;
  return fruit;
}

function ensureFruits() {
  const want = Math.min(MAX_FRUITS, Math.max(1, lobby.fruitCount));
  let guard = 0;
  while (fruits.length < want && guard++ < 10) {
    if (!addFruit()) break;
  }
  if (fruits.length > want) {
    fruits.length = want;
    worldRev++;
  }
}

function broadcastState() {
  const snapshot = {};
  for (const [id, player] of players) {
    snapshot[id] = publicPlayer(player);
  }
  io.emit("state", {
    players: snapshot,
    fruits,
    lobby: publicLobby(),
    rev: worldRev,
  });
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
    grid: lobby.mapSize,
    lobby: publicLobby(),
    snapshotMs: SNAPSHOT_MS,
    players: players.size,
  });

  // Lobby-wide settings. Anyone on the title screen may propose them; the
  // relay is the source of truth and echoes the result back to everyone.
  socket.on("lobby", (payload) => {
    if (!payload || typeof payload !== "object") return;

    const nextMap = Number(payload.mapSize);
    if (MAP_SIZES.includes(nextMap) && nextMap !== lobby.mapSize) {
      // A resize mid-run would put bodies outside the board, so it is only
      // accepted while every player is on the menu.
      if (players.size > 0) {
        socket.emit("lobby-locked", { lobby: publicLobby() });
        return;
      }
      lobby.mapSize = nextMap;
      fruits = [];
      nextFruitId = 1;
      worldRev++;
    }

    const nextCount = clampInt(payload.fruitCount, 1, MAX_FRUITS, lobby.fruitCount);
    if (nextCount !== lobby.fruitCount) {
      lobby.fruitCount = nextCount;
      worldRev++;
    }

    ensureFruits();
    io.emit("lobby", publicLobby());
    broadcastState();
  });

  // A client ate a fruit. The relay removes it for the whole lobby and puts a
  // fresh one on the board, so nobody else can eat the same fruit.
  socket.on("eat", (payload) => {
    const fruitId = clampInt(payload && payload.fruitId, -1, Number.MAX_SAFE_INTEGER, -1);
    if (fruitId < 0) return;
    const player = players.get(socket.id);
    if (!player) return;

    const index = fruits.findIndex((fruit) => fruit.id === fruitId);
    if (index < 0) return;

    // The client's published head can lag one tick behind, so allow a small
    // radius instead of demanding an exact cell match.
    const fruit = fruits[index];
    const head = player.snake[0];
    if (head && Math.abs(head.x - fruit.x) + Math.abs(head.z - fruit.z) > 3) return;

    fruits.splice(index, 1);
    worldRev++;
    ensureFruits();
    broadcastState();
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
    const name = sanitizeName(payload.name);
    if (name) player.name = name;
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

// Fill the board before the first client arrives.
ensureFruits();

// Broadcast every player's snake + the shared fruit 20 times per second,
// exactly like the movement relay in the blueprint (but with the full body).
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
