/* ═══════════════════════════════════════════════════════════════
   MULTIPLAYER CLIENT
   Sends this snake to the relay 20 times/sec and keeps a smoothed
   copy of every other snake. The game keeps running locally, so
   the server being asleep can never stop a solo run.
   ═══════════════════════════════════════════════════════════════ */

const NET_SEGMENTS = 96;
const STALE_MS = 12000;
const MAP_SIZES = [25, 35, 45];
const FRUIT_KINDS = new Set(['apple', 'orange', 'banana', 'berry', 'melon', 'cherry']);
const MAX_FRUITS = 5;
const NAME_MAX = 12;
const DEFAULT_NAME = 'SNAKE';
const ROOM_MAX = 8;
const ROOM_CODE_RE = /^[A-Z0-9]{2,8}$/;
const DEFAULT_ROOM = 'MAIN';

function sanitizeName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}

function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return '';
  const code = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_MAX);
  return ROOM_CODE_RE.test(code) ? code : '';
}

function readRequestedRoom() {
  try {
    const raw = new URLSearchParams(window.location.search).get('room');
    const code = normalizeRoomCode(raw || '');
    return code === DEFAULT_ROOM ? '' : code;
  } catch (e) {
    return '';
  }
}

const remotes = new Map();
const listeners = new Set();
const lobbyListeners = new Set();
const lobbyLockedListeners = new Set();
const roomListeners = new Set();

let socket = null;
let initialized = false;
let enabled = false;
let serverUrl = '';
let selfId = null;
let status = 'solo';
let lastStatus = '';
let lastCount = -1;
let serverFull = false;
// '' = public room, otherwise an invite code from ?room=CODE
let requestedRoom = readRequestedRoom();
let roomCode = '';
// null until the relay's welcome tells us whether it knows about rooms
let roomSupported = null;

// The relay owns these. Every browser in the lobby reads the same values, so
// fruit positions and the board size can never drift between players.
let lobby = { mapSize: MAP_SIZES[0], fruitCount: 3 };
let lobbySeen = false;
let fruits = [];
let worldRev = 0;
// True only once a relay actually sends fruit data. An older relay (movement
// only) leaves this false, so the client keeps simulating fruit locally.
let worldSync = false;

function sanitizeLobby(raw) {
  if (!raw || typeof raw !== 'object') return;
  const mapSize = Number(raw.mapSize);
  const fruitCount = Math.round(Number(raw.fruitCount));
  const next = {
    mapSize: MAP_SIZES.includes(mapSize) ? mapSize : lobby.mapSize,
    fruitCount: Number.isFinite(fruitCount)
      ? Math.min(MAX_FRUITS, Math.max(1, fruitCount))
      : lobby.fruitCount,
  };
  const first = !lobbySeen;
  const changed = next.mapSize !== lobby.mapSize || next.fruitCount !== lobby.fruitCount;
  lobby = next;
  lobbySeen = true;
  if (changed || first) {
    for (const fn of lobbyListeners) fn(lobbyInfo());
  }
}

function lobbyInfo() {
  return { mapSize: lobby.mapSize, fruitCount: lobby.fruitCount, seen: lobbySeen };
}

function normalizeUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw.replace(/\/+$/, '');
  if (/^(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(raw)) {
    return 'http://' + raw.replace(/\/+$/, '');
  }
  return 'https://' + raw.replace(/\/+$/, '');
}

function resolveServerUrl() {
  let query = null;
  try {
    query = new URLSearchParams(window.location.search).get('server');
  } catch (e) { /* ignore */ }
  if (query) return normalizeUrl(query);

  const config = window.SNAKE_CONFIG || {};
  if (config.serverUrl) return normalizeUrl(config.serverUrl);

  // Running from python -m http.server / VS Code Live Server? Try the
  // usual local relay port automatically.
  const host = window.location.hostname;
  if (
    (host === 'localhost' || host === '127.0.0.1' || host === '::1') &&
    /^https?:$/.test(window.location.protocol)
  ) {
    return `${window.location.protocol}//${host}:3000`;
  }
  return '';
}

function onlineCount() {
  return socket && socket.connected ? 1 + remotes.size : 0;
}

function statusInfo() {
  return {
    status,
    count: onlineCount(),
    enabled,
    serverUrl,
  };
}

function roomInfo() {
  if (roomSupported === false) return { code: '', custom: false, supported: false };
  const code = roomSupported === true
    ? (roomCode || DEFAULT_ROOM)
    : (requestedRoom || DEFAULT_ROOM);
  return { code, custom: code !== DEFAULT_ROOM, supported: roomSupported };
}

function emitRoom() {
  const info = roomInfo();
  for (const fn of roomListeners) fn(info);
}

function emitStatus(force = false) {
  const count = onlineCount();
  if (!force && status === lastStatus && count === lastCount) return;
  lastStatus = status;
  lastCount = count;
  const info = statusInfo();
  for (const fn of listeners) fn(info);
}

function setStatus(next) {
  if (status === next) return;
  status = next;
  emitStatus(true);
}

function sanitizeSnake(rawSnake) {
  if (!Array.isArray(rawSnake)) return [];
  const grid = lobby.mapSize;
  const snake = [];
  const limit = Math.min(rawSnake.length, NET_SEGMENTS);
  for (let i = 0; i < limit; i++) {
    const cell = rawSnake[i];
    if (!cell || typeof cell !== 'object') break;
    const x = Math.round(Number(cell.x));
    const z = Math.round(Number(cell.z));
    if (!Number.isFinite(x) || !Number.isFinite(z)) break;
    snake.push({
      x: Math.min(grid - 1, Math.max(0, x)),
      z: Math.min(grid - 1, Math.max(0, z)),
    });
  }
  return snake;
}

function sanitizeFruits(rawFruits) {
  if (!Array.isArray(rawFruits)) return [];
  const grid = lobby.mapSize;
  const cleaned = [];
  for (const raw of rawFruits) {
    if (!raw || typeof raw !== 'object') continue;
    const id = Math.round(Number(raw.id));
    const x = Math.round(Number(raw.x));
    const z = Math.round(Number(raw.z));
    if (!Number.isFinite(id) || id < 0) continue;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    cleaned.push({
      id,
      x: Math.min(grid - 1, Math.max(0, x)),
      z: Math.min(grid - 1, Math.max(0, z)),
      kind: FRUIT_KINDS.has(raw.kind) ? raw.kind : 'apple',
    });
  }
  return cleaned;
}

function sanitizeDir(rawDir) {
  if (!rawDir || typeof rawDir !== 'object') return { x: 0, z: -1 };
  const x = Math.sign(Number(rawDir.x) || 0);
  const z = Math.sign(Number(rawDir.z) || 0);
  if ((x === 0) === (z === 0)) return { x: 0, z: -1 };
  return { x, z };
}

function animT(remote, now) {
  if (!remote.duration) return 1;
  return Math.min(1, Math.max(0, (now - remote.start) / remote.duration));
}

function copyCell(cell) {
  return { x: cell.x, z: cell.z };
}

function updateRemote(id, raw, now) {
  const cells = sanitizeSnake(raw.snake);
  if (!cells.length) return;

  const stepMs = Number(raw.stepDuration) || 0.172;
  const duration = Math.min(500, Math.max(60, stepMs * 1000));

  let remote = remotes.get(id);
  if (!remote) {
    remote = {
      id,
      from: cells.map(copyCell),
      to: cells.map(copyCell),
      start: now - duration, // start settled, then animate from new snapshots
      duration,
      dir: sanitizeDir(raw.dir),
      palette: 'classic',
      name: DEFAULT_NAME,
      score: 0,
      boosting: false,
      alive: true,
      lastSeen: now,
    };
    remotes.set(id, remote);
  } else {
    const t = animT(remote, now);
    const current = [];
    const count = Math.max(remote.from.length, remote.to.length);
    for (let i = 0; i < count; i++) {
      const a = remote.from[i] || remote.to[i];
      const b = remote.to[i] || a;
      current[i] = {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      };
    }

    let changed = cells.length !== remote.to.length;
    for (let i = 0; i < cells.length && !changed; i++) {
      const target = cells[i];
      const old = remote.to[i];
      if (!old || old.x !== target.x || old.z !== target.z) changed = true;
    }

    if (changed) {
      // Start the next movement from wherever this snake is drawn right now,
      // not from an older grid cell, so body segments never pop backwards.
      remote.from = cells.map((target, i) => (
        current[i] ? { x: current[i].x, z: current[i].z } : copyCell(target)
      ));
      remote.to = cells.map(copyCell);
      remote.start = now;
      remote.duration = duration;
    }
  }

  remote.dir = sanitizeDir(raw.dir);
  remote.palette = typeof raw.palette === 'string' ? raw.palette : 'classic';
  remote.name = sanitizeName(raw.name) || DEFAULT_NAME;
  remote.score = Math.max(0, Math.floor(Number(raw.score) || 0));
  remote.boosting = Boolean(raw.boosting);
  remote.alive = raw.alive !== false;
  remote.lastSeen = now;
}

function pruneRemotes(now) {
  for (const [id, remote] of remotes) {
    if (!remote.alive || now - remote.lastSeen > STALE_MS) remotes.delete(id);
  }
}

function sampleRemotePlayers(now = performance.now()) {
  pruneRemotes(now);
  const result = [];
  for (const remote of remotes.values()) {
    const t = animT(remote, now);
    const snake = [];
    for (let i = 0; i < remote.to.length; i++) {
      const a = remote.from[i] || remote.to[i];
      const b = remote.to[i];
      snake.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
    result.push({
      id: remote.id,
      snake,
      dir: remote.dir,
      palette: remote.palette,
      name: remote.name,
      score: remote.score,
      boosting: remote.boosting,
    });
  }
  return result;
}

function connect() {
  if (typeof window.io !== 'function') {
    setStatus('offline');
    return;
  }

  try {
    socket = window.io(serverUrl, {
      auth: { room: requestedRoom || '' },
      forceNew: true,
      transports: ['websocket', 'polling'],
      timeout: 30000,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 6000,
    });
  } catch (e) {
    setStatus('offline');
    return;
  }

  socket.on('connect', () => {
    selfId = socket.id;
    remotes.clear();
    serverFull = false;
    // Re-read the lobby from the fresh welcome, even if it happens to match
    // what this client saw before a disconnect: local solo edits made while
    // offline must not leak into the shared board.
    lobbySeen = false;
    worldSync = false;
    setStatus('online');
  });

  socket.on('welcome', (info) => {
    if (!info || typeof info !== 'object') return;
    if (typeof info.id === 'string') selfId = info.id;
    const code = normalizeRoomCode(typeof info.room === 'string' ? info.room : '');
    if (code) {
      roomSupported = true;
      roomCode = code;
      requestedRoom = code === DEFAULT_ROOM ? '' : code;
    } else {
      // Movement-only / older relay: no rooms yet, keep the public lobby.
      roomSupported = false;
      roomCode = '';
    }
    if (info.lobby) sanitizeLobby(info.lobby);
    emitRoom();
  });

  socket.on('state', (payload) => {
    if (!payload || typeof payload !== 'object') return;

    // New relay payload is { players, fruits, lobby, rev }; the bare players
    // map is still accepted if an older server is deployed.
    const players = payload.players && typeof payload.players === 'object'
      ? payload.players
      : (payload.fruits || payload.lobby || payload.rev !== undefined ? {} : payload);

    if (payload.lobby) sanitizeLobby(payload.lobby);
    if (Array.isArray(payload.fruits)) {
      fruits = sanitizeFruits(payload.fruits);
      worldRev = Number.isFinite(Number(payload.rev)) ? Number(payload.rev) : worldRev + 1;
      worldSync = true;
    }

    const now = performance.now();
    const seen = new Set();
    for (const id in players) {
      if (id === socket.id) continue;
      const raw = players[id];
      if (!raw || !Array.isArray(raw.snake) || !raw.snake.length) continue;
      seen.add(id);
      updateRemote(id, raw, now);
    }
    for (const id of remotes.keys()) {
      if (!seen.has(id)) remotes.delete(id);
    }
    pruneRemotes(now);
    emitStatus();
  });

  socket.on('lobby', (raw) => {
    sanitizeLobby(raw);
  });

  socket.on('lobby-locked', (payload) => {
    if (payload && payload.lobby) sanitizeLobby(payload.lobby);
    for (const fn of lobbyLockedListeners) fn(lobbyInfo());
  });

  socket.on('disconnect', () => {
    selfId = null;
    remotes.clear();
    fruits = [];
    worldRev++;
    setStatus(serverFull ? 'full' : enabled ? 'offline' : 'solo');
  });

  socket.on('connect_error', () => {
    if (!socket.connected) setStatus('offline');
  });

  socket.on('reconnect_attempt', () => {
    setStatus('connecting');
  });

  socket.on('server-full', () => {
    serverFull = true;
    setStatus('full');
  });
}

export const net = {
  get status() { return status; },
  get enabled() { return enabled; },
  get selfId() { return selfId; },
  get serverUrl() { return serverUrl; },
  get lobby() { return lobbyInfo(); },
  get fruits() { return fruits; },
  get worldRev() { return worldRev; },
  get room() { return roomInfo(); },
  // Whether the relay is publishing the shared fruit board.
  get hasWorld() { return worldSync; },

  init() {
    if (initialized) return;
    initialized = true;
    serverUrl = resolveServerUrl();
    enabled = Boolean(serverUrl);
    if (!enabled) {
      setStatus('solo');
      return;
    }
    setStatus('connecting');
    connect();
  },

  onStatus(fn) {
    listeners.add(fn);
    fn(statusInfo());
    return () => listeners.delete(fn);
  },

  onRoom(fn) {
    roomListeners.add(fn);
    fn(roomInfo());
    return () => roomListeners.delete(fn);
  },

  onLobby(fn) {
    lobbyListeners.add(fn);
    if (lobbySeen) fn(lobbyInfo());
    return () => lobbyListeners.delete(fn);
  },

  onLobbyLocked(fn) {
    lobbyLockedListeners.add(fn);
    return () => lobbyLockedListeners.delete(fn);
  },

  // Move this client into another relay room without reloading the page.
  // '' (or MAIN) returns to the public lobby. The handshake carries the new
  // room code, so the relay starts sending that room's world from scratch.
  joinRoom(rawCode) {
    const code = normalizeRoomCode(String(rawCode || ''));
    const next = code === DEFAULT_ROOM ? '' : code;
    if (next === requestedRoom && socket && socket.connected && status === 'online') return;

    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }

    requestedRoom = next;
    roomCode = '';
    roomSupported = null;
    selfId = null;
    serverFull = false;
    remotes.clear();
    fruits = [];
    worldRev++;
    lobbySeen = false;
    worldSync = false;

    if (!enabled || typeof window.io !== 'function') {
      setStatus('solo');
      emitRoom();
      return;
    }
    setStatus('connecting');
    emitRoom();
    connect();
  },

  // Ask the relay to change a lobby-wide setting (map size / fruit count).
  // The relay echoes the accepted values back through `lobby`.
  setLobby(patch) {
    if (!socket || !socket.connected || !patch) return;
    socket.emit('lobby', patch);
  },

  // Announce a fruit this snake just ate. The relay removes it for everyone.
  eat(fruitId) {
    if (!socket || !socket.connected) return;
    socket.emit('eat', { fruitId });
  },

  publish(snapshot) {
    if (!socket || !socket.connected || !snapshot || !snapshot.snake.length) return;
    socket.volatile.emit('state', {
      snake: snapshot.snake,
      dir: snapshot.dir,
      score: snapshot.score,
      name: sanitizeName(snapshot.name) || DEFAULT_NAME,
      boosting: snapshot.boosting,
      palette: snapshot.palette,
      stepDuration: snapshot.stepDuration,
      alive: snapshot.alive !== false,
    });
  },

  // Tell the relay to remove this snake immediately (title screen).
  leave() {
    if (socket && socket.connected) socket.emit('leave');
  },

  sample(now) {
    return sampleRemotePlayers(now);
  },

  count() {
    return onlineCount();
  },
};
