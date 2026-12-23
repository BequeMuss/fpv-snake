const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT) || 3000;
const MAP_SIZES = [25, 35, 45];
const MAX_PLAYERS = 16; // per room
const MAX_ROOMS = 200;
const ROOM_TTL_MS = 5 * 60 * 1000; // empty invite rooms linger briefly for reconnects
const MAX_SEGMENTS = 96;
const START_LEN = 3;
const MAX_FRUITS = 5;
const SNAPSHOT_MS = 50; // 20 broadcasts per second
const STALE_MS = 12000;
const MIN_STATE_GAP_MS = 12; // ignores floods, while allowing 20 Hz clients
const NAME_MAX = 12;
const DEFAULT_NAME = "SNAKE";
const DEFAULT_ROOM = "MAIN";
const ROOM_CODE_RE = /^[A-Z0-9]{2,8}$/;
const FRUIT_KINDS = ["apple", "orange", "banana", "berry", "melon", "cherry"];
const PALETTES = new Set([
  "classic", "emerald", "royal", "grape", "lava", "candy", "gold",
]);

// Every invite code gets its own room with its own players, shared fruit,
// lobby settings and world revision. Clients without a room code land in the
// public MAIN room, which keeps working exactly like the original relay.
const rooms = new Map();

function normalizeRoomCode(raw) {
  if (typeof raw !== "string") return DEFAULT_ROOM;
  const code = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return ROOM_CODE_RE.test(code) ? code : DEFAULT_ROOM;
}

function roomChannel(code) {
  return `room:${code}`;
}

function createRoom(code) {
  return {
    code,
    players: new Map(),
    lobby: { mapSize: MAP_SIZES[0], fruitCount: 3 },
    fruits: [],
    nextFruitId: 1,
    worldRev: 0,
    connected: 0,
    touchedAt: Date.now(),
  };
}

// Drop empty invite rooms after their grace period (or immediately when a
// burst of new rooms needs headroom). The public MAIN room always stays.
function pruneRooms(minIdleMs = ROOM_TTL_MS) {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (code === DEFAULT_ROOM || room.connected > 0) continue;
    if (now - room.touchedAt >= minIdleMs) rooms.delete(code);
  }
}

function openRoom(rawCode) {
  let code = normalizeRoomCode(rawCode);
  if (!rooms.has(code)) {
    if (code !== DEFAULT_ROOM && rooms.size >= MAX_ROOMS) {
      pruneRooms(0);
    }
    if (code !== DEFAULT_ROOM && rooms.size >= MAX_ROOMS) {
      // Too many live rooms: fall back to the public lobby instead of failing.
      code = DEFAULT_ROOM;
    }
    if (!rooms.has(code)) rooms.set(code, createRoom(code));
  }
  const room = rooms.get(code);
  room.touchedAt = Date.now();
  ensureFruits(room);
  return room;
}

function totalPlayers() {
  let count = 0;
  for (const room of rooms.values()) count += room.players.size;
  return count;
}

// Set CLIENT_ORIGIN in Render to your GitHub Pages URL once everything works.
// A comma-separated list is supported (for example localhost + production).
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "*";
const allowedOrigins = CLIENT_ORIGIN.trim() === "*"
  ? "*"
  : CLIENT_ORIGIN.split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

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
  res.type("text/plain").send(
    `SNAKE 3D relay is running. ${totalPlayers()} snake(s) online in ${rooms.size} room(s).`
  );
});

app.get("/health", (req, res) => {
  const main = rooms.get(DEFAULT_ROOM);
  res.json({
    ok: true,
    players: totalPlayers(),
    rooms: rooms.size,
    lobby: main ? publicLobby(main) : { mapSize: MAP_SIZES[0], fruitCount: 3 },
    fruits: main ? main.fruits.length : 0,
    uptime: process.uptime(),
  });
});

// A few fallback lanes, used only if a client's first payload is malformed.
const SPAWN_LANES = [
  { fx: 0.5, fz: 0.16, dir: { x: 0, z: -1 } },
  { fx: 0.16, fz: 0.5, dir: { x: 1, z: 0 } },
  { fx: 0.84, fz: 0.5, dir: { x: -1, z: 0 } },
  { fx: 0.5, fz: 0.84, dir: { x: 0, z: 1 } },
  { fx: 0.16, fz: 0.16, dir: { x: 1, z: 0 } },
  { fx: 0.84, fz: 0.84, dir: { x: -1, z: 0 } },
];

function spawnForSlot(room, slot) {
  const grid = room.lobby.mapSize;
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

function sanitizeSnake(rawSnake, room) {
  if (!Array.isArray(rawSnake)) return [];
  const grid = room.lobby.mapSize;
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

// Names are cosmetic and shown to everyone in the room, so strip control
// characters and cap the length like everything else clients send.
function sanitizeName(rawName) {
  if (typeof rawName !== "string") return "";
  return rawName
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX);
}

function makeSpawnSnake(spawn, room) {
  const grid = room.lobby.mapSize;
  const snake = [];
  for (let i = 0; i < START_LEN; i++) {
    snake.push({
      x: Math.min(grid - 1, Math.max(0, spawn.x - spawn.dir.x * i)),
      z: Math.min(grid - 1, Math.max(0, spawn.z - spawn.dir.z * i)),
    });
  }
  return snake;
}

function createPlayer(id, room) {
  const spawn = spawnForSlot(room, room.players.size);
  return {
    id,
    snake: makeSpawnSnake(spawn, room),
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

function rejectFull(socket, room) {
  if (socket._fullRejected) return;
  socket._fullRejected = true;
  socket.emit("server-full", { maxPlayers: MAX_PLAYERS, room: room.code });
  // Give the tiny event a moment to leave before closing the transport.
  setTimeout(() => socket.disconnect(true), 250);
}

function publicLobby(room) {
  return { mapSize: room.lobby.mapSize, fruitCount: room.lobby.fruitCount };
}

function fruitCellKey(x, z, room) {
  return z * room.lobby.mapSize + x;
}

function occupiedCells(room) {
  const occupied = new Set();
  for (const fruit of room.fruits) occupied.add(fruitCellKey(fruit.x, fruit.z, room));
  for (const player of room.players.values()) {
    for (const cell of player.snake) occupied.add(fruitCellKey(cell.x, cell.z, room));
  }
  return occupied;
}

function addFruit(room) {
  if (room.fruits.length >= Math.min(MAX_FRUITS, room.lobby.fruitCount)) return null;
  const grid = room.lobby.mapSize;
  const occupied = occupiedCells(room);
  const heads = [];
  for (const player of room.players.values()) {
    if (player.snake[0]) heads.push(player.snake[0]);
  }

  let cell = null;
  for (let tries = 0; tries < 600; tries++) {
    const x = (Math.random() * grid) | 0;
    const z = (Math.random() * grid) | 0;
    if (occupied.has(fruitCellKey(x, z, room))) continue;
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
    id: room.nextFruitId++,
    x: cell.x,
    z: cell.z,
    kind: FRUIT_KINDS[(Math.random() * FRUIT_KINDS.length) | 0],
  };
  room.fruits.push(fruit);
  room.worldRev++;
  return fruit;
}

function ensureFruits(room) {
  const want = Math.min(MAX_FRUITS, Math.max(1, room.lobby.fruitCount));
  let guard = 0;
  while (room.fruits.length < want && guard++ < 10) {
    if (!addFruit(room)) break;
  }
  if (room.fruits.length > want) {
    room.fruits.length = want;
    room.worldRev++;
  }
}

function broadcastState(room) {
  const snapshot = {};
  for (const [id, player] of room.players) {
    snapshot[id] = publicPlayer(player);
  }
  io.to(roomChannel(room.code)).emit("state", {
    room: room.code,
    players: snapshot,
    fruits: room.fruits,
    lobby: publicLobby(room),
    rev: room.worldRev,
  });
}

io.on("connection", (socket) => {
  const auth = socket.handshake.auth && typeof socket.handshake.auth === "object"
    ? socket.handshake.auth
    : {};
  const query = socket.handshake.query && typeof socket.handshake.query === "object"
    ? socket.handshake.query
    : {};
  // Invite links send their room code in the handshake; anything missing or
  // malformed falls back to the public room.
  const room = openRoom(auth.room || query.room);
  room.connected++;
  room.touchedAt = Date.now();
  socket.join(roomChannel(room.code));

  socket.on("disconnect", () => {
    room.players.delete(socket.id);
    room.connected = Math.max(0, room.connected - 1);
    room.touchedAt = Date.now();
  });

  if (room.players.size >= MAX_PLAYERS) {
    rejectFull(socket, room);
    return;
  }

  // Players are added when their first "state" arrives, not when the socket
  // connects, so people sitting on the title screen do not appear in a run.
  socket.emit("welcome", {
    id: socket.id,
    room: room.code,
    grid: room.lobby.mapSize,
    lobby: publicLobby(room),
    snapshotMs: SNAPSHOT_MS,
    players: room.players.size,
  });

  // Lobby-wide settings. Anyone on the title screen may propose them; the
  // relay is the source of truth and echoes the result to the whole room.
  socket.on("lobby", (payload) => {
    if (!payload || typeof payload !== "object") return;

    const nextMap = Number(payload.mapSize);
    if (MAP_SIZES.includes(nextMap) && nextMap !== room.lobby.mapSize) {
      // A resize mid-run would put bodies outside the board, so it is only
      // accepted while every player in this room is on the menu.
      if (room.players.size > 0) {
        socket.emit("lobby-locked", { lobby: publicLobby(room) });
        return;
      }
      room.lobby.mapSize = nextMap;
      room.fruits = [];
      room.nextFruitId = 1;
      room.worldRev++;
    }

    const nextCount = clampInt(payload.fruitCount, 1, MAX_FRUITS, room.lobby.fruitCount);
    if (nextCount !== room.lobby.fruitCount) {
      room.lobby.fruitCount = nextCount;
      room.worldRev++;
    }

    ensureFruits(room);
    io.to(roomChannel(room.code)).emit("lobby", publicLobby(room));
    broadcastState(room);
  });

  // A client ate a fruit. The relay removes it for the whole room and puts a
  // fresh one on the board, so nobody else in the room can eat the same fruit.
  socket.on("eat", (payload) => {
    const fruitId = clampInt(payload && payload.fruitId, -1, Number.MAX_SAFE_INTEGER, -1);
    if (fruitId < 0) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    const index = room.fruits.findIndex((fruit) => fruit.id === fruitId);
    if (index < 0) return;

    // The client's published head can lag one tick behind, so allow a small
    // radius instead of demanding an exact cell match.
    const fruit = room.fruits[index];
    const head = player.snake[0];
    if (head && Math.abs(head.x - fruit.x) + Math.abs(head.z - fruit.z) > 3) return;

    room.fruits.splice(index, 1);
    room.worldRev++;
    ensureFruits(room);
    broadcastState(room);
  });

  socket.on("state", (payload) => {
    if (socket._fullRejected) return;
    if (!payload || typeof payload !== "object") return;

    // A client may have sent "leave" from the title screen and then started
    // another run without reconnecting, so re-admit it on the next snapshot.
    let player = room.players.get(socket.id);
    if (!player) {
      if (room.players.size >= MAX_PLAYERS) {
        rejectFull(socket, room);
        return;
      }
      player = createPlayer(socket.id, room);
      room.players.set(socket.id, player);
    }

    const now = Date.now();
    if (now - player.lastStateAt < MIN_STATE_GAP_MS) return;
    player.lastStateAt = now;

    const snake = sanitizeSnake(payload.snake, room);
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
    room.players.delete(socket.id);
    room.touchedAt = Date.now();
  });
});

// Fill the public board before the first client arrives.
openRoom(DEFAULT_ROOM);

// Broadcast every room's snakes + shared fruit 20 times per second.
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.connected > 0) broadcastState(room);
  }
}, SNAPSHOT_MS);

// Drop clients that stopped reporting in (lost network, sleeping laptop,
// or a tab that was closed without a clean disconnect), then retire any
// invite rooms that have been empty for a while.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const [id, player] of room.players) {
      if (now - player.updatedAt > STALE_MS) room.players.delete(id);
    }
  }
  pruneRooms();
}, 2000);

server.listen(PORT, () => {
  console.log(`SNAKE 3D relay running on port ${PORT}`);
});
