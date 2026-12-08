/* ═══════════════════════════════════════════════════════════════
   MULTIPLAYER CLIENT
   Sends this snake to the relay 20 times/sec and keeps a smoothed
   copy of every other snake. The game keeps running locally, so
   the server being asleep can never stop a solo run.
   ═══════════════════════════════════════════════════════════════ */

const GRID = 25;
const NET_SEGMENTS = 96;
const STALE_MS = 12000;

const remotes = new Map();
const listeners = new Set();

let socket = null;
let initialized = false;
let enabled = false;
let serverUrl = '';
let selfId = null;
let status = 'solo';
let lastStatus = '';
let lastCount = -1;
let serverFull = false;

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
  const snake = [];
  const limit = Math.min(rawSnake.length, NET_SEGMENTS);
  for (let i = 0; i < limit; i++) {
    const cell = rawSnake[i];
    if (!cell || typeof cell !== 'object') break;
    const x = Math.round(Number(cell.x));
    const z = Math.round(Number(cell.z));
    if (!Number.isFinite(x) || !Number.isFinite(z)) break;
    snake.push({
      x: Math.min(GRID - 1, Math.max(0, x)),
      z: Math.min(GRID - 1, Math.max(0, z)),
    });
  }
  return snake;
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
    setStatus('online');
  });

  socket.on('welcome', (info) => {
    if (info && typeof info.id === 'string') selfId = info.id;
  });

  socket.on('state', (players) => {
    if (!players || typeof players !== 'object') return;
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

  socket.on('disconnect', () => {
    selfId = null;
    remotes.clear();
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

  publish(snapshot) {
    if (!socket || !socket.connected || !snapshot || !snapshot.snake.length) return;
    socket.volatile.emit('state', {
      snake: snapshot.snake,
      dir: snapshot.dir,
      score: snapshot.score,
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
