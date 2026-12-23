import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { net } from './multiplayer.js';

/* ═══════════════════════════════════════════════════════════════
   CONFIG
   ═══════════════════════════════════════════════════════════════ */
const MAP_SIZES = [25, 35, 45];
let GRID = MAP_SIZES[0];
let HALF = (GRID - 1) / 2;
let BOUND = GRID / 2;
const CELL = 1;
const MAX_LEN = 300;
const START_LEN = 3;
const BASE_STEP = 0.172;
const MIN_STEP = 0.09;
const BOOST_MULT = 1.7;
const FOOD_GROWTH = 2;
const COMBO_WINDOW = 4.5;
const UP = new THREE.Vector3(0, 1, 0);

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt));
const dampAngle = (current, target, lambda, dt) => {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-lambda * dt));
};
const padScore = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');
const hexCss = (n) => '#' + n.toString(16).padStart(6, '0');

/* ═══════════════════════════════════════════════════════════════
   DESIGN OPTIONS
   ═══════════════════════════════════════════════════════════════ */
const DEFAULT_OPTIONS = {
  snake: 'classic',
  fruit: 'mixed',
  fruitCount: 3,
  theme: 'garden',
  mapSize: 25,
  floor: 'checker',
};

const SNAKE_PALETTES = {
  classic: { name: 'CLASSIC', colors: [0x63c24a, 0x50a63a, 0x438c31], head: 0x74cf55 },
  emerald: { name: 'EMERALD', colors: [0x39d6a0, 0x26b98a, 0x1a8f6b], head: 0x4fe6b4 },
  royal:   { name: 'ROYAL',   colors: [0x5a8cff, 0x4270e6, 0x2f55b8], head: 0x6fa1ff },
  grape:   { name: 'GRAPE',   colors: [0xb06bff, 0x9450e6, 0x7138b8], head: 0xc48bff },
  lava:    { name: 'LAVA',    colors: [0xff9a3c, 0xf5762a, 0xc64f18], head: 0xffb05c },
  candy:   { name: 'CANDY',   colors: [0xff8fc4, 0xf26ba8, 0xc94a86], head: 0xffa8d2 },
  gold:    { name: 'GOLD',    colors: [0xffd95c, 0xf2bd37, 0xcf9418], head: 0xffe585 },
};

const FRUIT_INFO = {
  apple:  { name: 'APPLE',  map: '#d9453d', spark: [0xd9453d, 0x7ecf5c, 0xf7f0dc, 0xffd66b] },
  orange: { name: 'ORANGE', map: '#f08a2a', spark: [0xf08a2a, 0xffc04d, 0x7ecf5c, 0xfff3d0] },
  banana: { name: 'BANANA', map: '#f5d23c', spark: [0xf5d23c, 0xfff2a8, 0xd6b02a, 0xfff8dd] },
  berry:  { name: 'BERRY',  map: '#a24bd6', spark: [0xa24bd6, 0xd38cff, 0x7ecf5c, 0xf7f0dc] },
  melon:  { name: 'MELON',  map: '#6dbb4a', spark: [0x6dbb4a, 0xff7b7b, 0xf7f0dc, 0xd7f0b0] },
  cherry: { name: 'CHERRY', map: '#e03a52', spark: [0xe03a52, 0xff7d8e, 0x4fa33c, 0xffe3e8] },
};
const FRUIT_KINDS = Object.keys(FRUIT_INFO);

const ACHIEVEMENTS = [
  { id: 'first_bite', icon: '●', name: 'FIRST BITE', desc: 'Eat your first fruit' },
  { id: 'fruit_20', icon: '×20', name: 'FRUIT FEAST', desc: 'Eat 20 fruit in one run' },
  { id: 'combo_5', icon: '×5', name: 'CHAIN MASTER', desc: 'Reach a x5 chain' },
  { id: 'length_50', icon: '50', name: 'HALF CENTURY', desc: 'Grow to length 50' },
  { id: 'board_45', icon: '45²', name: 'BIG BOARD', desc: 'Reach length 10 on 45×45' },
  { id: 'score_500', icon: '500', name: 'HIGH ROLLER', desc: 'Score 500 in one run' },
  { id: 'fruit_100', icon: '100', name: 'ORCHARD', desc: 'Eat 100 fruit in total' },
  { id: 'runs_10', icon: '10', name: 'REGULAR', desc: 'Finish 10 runs' },
];
const ACHIEVEMENT_IDS = ACHIEVEMENTS.map((a) => a.id);

const THEMES = {
  garden: {
    name: 'GARDEN', zenith: 0x2b78d1, mid: 0x7dbff5, horizon: 0xfaebc7, sunTint: 0xffc975,
    fog: 0xd7ecff, fogNear: 46, fogFar: 140,
    hemiSky: 0xe9f6ff, hemiGround: 0x71944a, hemiInt: 0.95,
    sun: 0xfff1d0, sunInt: 1.95, fill: 0xcfe7ff, fillInt: 0.55,
    grass: 0xffffff, board: 0xf2e8d4, wood: 0x9b6a45, woodDark: 0x7c5134,
    cloud: 0xffffff, sunSprite: 0xfff2c4, sunSpriteOp: 0.8, exposure: 1.02,
  },
  sunset: {
    name: 'SUNSET', zenith: 0x3a2b72, mid: 0xd9743f, horizon: 0xffd9a0, sunTint: 0xffb066,
    fog: 0xf0b27a, fogNear: 40, fogFar: 128,
    hemiSky: 0xffd9b0, hemiGround: 0x6b5836, hemiInt: 0.82,
    sun: 0xffb877, sunInt: 1.75, fill: 0xb87cff, fillInt: 0.45,
    grass: 0xc7a86a, board: 0xf0d8b4, wood: 0x8c5a3c, woodDark: 0x6b4029,
    cloud: 0xffd9c0, sunSprite: 0xffd18a, sunSpriteOp: 0.95, exposure: 1.05,
  },
  night: {
    name: 'NIGHT', zenith: 0x070e28, mid: 0x162a5c, horizon: 0x3c5c8c, sunTint: 0xbcd4ff,
    fog: 0x14213d, fogNear: 32, fogFar: 118,
    hemiSky: 0x5a74a8, hemiGround: 0x2c4030, hemiInt: 0.85,
    sun: 0xb4ccff, sunInt: 1.25, fill: 0x6a7cb8, fillInt: 0.45,
    grass: 0x4a6a4c, board: 0x8a9a80, wood: 0x5a554e, woodDark: 0x403c37,
    cloud: 0x4a5a86, sunSprite: 0xdfe9ff, sunSpriteOp: 0.7, exposure: 1.1,
  },
  snow: {
    name: 'SNOW', zenith: 0x8fb9dc, mid: 0xc4dcf0, horizon: 0xf4f8ff, sunTint: 0xfff4dc,
    fog: 0xe6f1fb, fogNear: 38, fogFar: 120,
    hemiSky: 0xf2f8ff, hemiGround: 0xa8c0cc, hemiInt: 1.0,
    sun: 0xfff6e0, sunInt: 1.7, fill: 0xcfe9ff, fillInt: 0.6,
    grass: 0xdde8e4, board: 0xf6fbff, wood: 0x8fa2ab, woodDark: 0x6c7f88,
    cloud: 0xffffff, sunSprite: 0xfff6e6, sunSpriteOp: 0.7, exposure: 1.0,
  },
  candy: {
    name: 'CANDY', zenith: 0x7c5cd6, mid: 0xd48ae8, horizon: 0xffd6e8, sunTint: 0xffe0f0,
    fog: 0xf2c8e4, fogNear: 40, fogFar: 130,
    hemiSky: 0xffd9f0, hemiGround: 0x8f6f9a, hemiInt: 0.95,
    sun: 0xffe6f2, sunInt: 1.8, fill: 0x9fd8ff, fillInt: 0.5,
    grass: 0xcfe6b8, board: 0xfff0f6, wood: 0xc98aa0, woodDark: 0xa76b80,
    cloud: 0xfff2fa, sunSprite: 0xffe6f2, sunSpriteOp: 0.85, exposure: 1.03,
  },
};

/* ═══════════════════════════════════════════════════════════════
   DOM
   ═══════════════════════════════════════════════════════════════ */
const canvas = $('scene');
const scoreEl = $('score');
const bestEl = $('best');
const lengthEl = $('length');
const speedEl = $('speed-val');
const speedFill = $('speed-fill');
const boostEl = $('boost-val');
const boostFill = $('boost-fill');
const comboBadge = $('combo-badge');
const comboNum = $('combo');
const comboFill = $('combo-fill');
const camLabel = $('cam-mode');
const minimap = $('minimap');
const mapCtx = minimap.getContext('2d');
const flashEl = $('flash');
const popupsEl = $('popups');
const toastEl = $('toast');
const countdownEl = $('countdown');
const countdownNum = $('countdown-num');
const netStat = $('net-stat');
const netCount = $('net-count');
const startNet = $('start-net');
const screens = {
  start: $('screen-start'),
  design: $('screen-design'),
  pause: $('screen-pause'),
  over: $('screen-over'),
};
const designBtn = $('design-btn');
const designPauseBtn = $('design-pause-btn');
const designDoneBtn = $('design-done-btn');
const snakeOptionsEl = $('snake-options');
const hapticOptionsEl = $('haptic-options');
const fruitOptionsEl = $('fruit-options');
const countOptionsEl = $('count-options');
const mapOptionsEl = $('map-options');
const themeOptionsEl = $('theme-options');
const floorOptionsEl = $('floor-options');
const snakeColorName = $('snake-color-name');
const fruitName = $('fruit-name');
const countName = $('count-name');
const mapName = $('map-name');
const mapSizeLabel = $('map-size');
const themeName = $('theme-name');
const floorNameEl = $('floor-name');
const floorFileBtn = $('floor-file-btn');
const floorFileInput = $('floor-file');
const floorUrlInput = $('floor-url');
const floorUrlBtn = $('floor-url-btn');
const floorRemoveBtn = $('floor-remove-btn');
const floorStatusEl = $('floor-status');
const startBest = $('start-best');
const overScore = $('over-score');
const overLength = $('over-length');
const overFood = $('over-food');
const overCombo = $('over-combo');
const overBest = $('over-best');
const overReason = $('over-reason');
const recordBadge = $('record-badge');
const shareBtn = $('share-btn');
const shareStatus = $('share-status');
const soundBtn = $('sound-btn');
const pauseSoundBtn = $('pause-sound-btn');
const pauseSoundVal = $('pause-sound-val');
const volumeRange = $('volume-range');
const cameraPauseBtn = $('camera-pause-btn');
const menuPauseBtn = $('menu-pause-btn');
const nameInput = $('name-input');
const nameCount = $('name-count');
const ladderWrap = $('ladder-wrap');
const ladderList = $('ladder-list');
const statBestScore = $('stat-best-score');
const statBestLength = $('stat-best-length');
const statBestCombo = $('stat-best-combo');
const statRuns = $('stat-runs');
const statTotalFruit = $('stat-fruit');
const statStreak = $('stat-streak');
const achievementGrid = $('achievement-grid');
const achievementCount = $('ach-count');
const dailyBtn = $('daily-btn');
const dailyTitle = $('daily-title');
const dailyInfo = $('daily-info');
const dailyStreak = $('daily-streak');
const overDaily = $('daily-result');
const overFoot = $('over-foot');
const restartBtn = $('restart-btn');
const roomBar = $('room-bar');
const roomCodeEl = $('room-code');
const inviteBtn = $('invite-btn');
const roomLeaveBtn = $('room-leave-btn');

/* ═══════════════════════════════════════════════════════════════
   SAVE / LOAD
   ═══════════════════════════════════════════════════════════════ */
const BEST_KEY = 'classic-snake-3d-best';
function loadBest() {
  try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; }
  catch (e) { return 0; }
}
function saveBest(v) {
  try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* ignore */ }
}

const STATS_KEY = 'classic-snake-3d-stats';
const DEFAULT_STATS = {
  runs: 0,
  totalFruit: 0,
  bestLength: 0,
  bestCombo: 1,
  bestScore: 0,
  bestRunFruit: 0,
  recordStreak: 0,
  bestStreak: 0,
  achievements: [],
};
function loadStats() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STATS_KEY) || '{}') || {}; } catch (e) { saved = {}; }
  const out = { ...DEFAULT_STATS, achievements: [] };
  for (const key of ['runs', 'totalFruit', 'bestLength', 'bestCombo', 'bestScore', 'bestRunFruit', 'recordStreak', 'bestStreak']) {
    const n = Number(saved[key]);
    if (Number.isFinite(n) && n >= 0) out[key] = Math.floor(n);
  }
  out.bestCombo = Math.max(1, out.bestCombo);
  out.bestScore = Math.max(out.bestScore, loadBest());
  const unlocked = Array.isArray(saved.achievements) ? saved.achievements : [];
  out.achievements = [...new Set(unlocked.filter((id) => ACHIEVEMENT_IDS.includes(id)))];
  return out;
}
function saveStats() {
  try { localStorage.setItem(STATS_KEY, JSON.stringify(state.stats)); } catch (e) { /* ignore */ }
}

/* ── daily seeded challenge ────────────────────────────── */
const DAILY_KEY = 'classic-snake-3d-daily';
const DAILY_RULES = { mapSize: 25, fruitCount: 3, fruit: 'mixed' };
const DAILY_SALT = 'snake3d-daily-v1:';
const DAILY_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function previousDateKey(key) {
  const m = DAILY_DATE_RE.exec(String(key || ''));
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() - 1);
  return localDateKey(d);
}

function formatDailyDate(key) {
  const m = DAILY_DATE_RE.exec(String(key || ''));
  if (!m) return 'TODAY';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return 'TODAY';
  const month = d.toLocaleString('en-US', { month: 'short' }).toUpperCase();
  return `${month} ${d.getDate()}`;
}

// FNV-1a string hash -> unsigned 32-bit seed for the day.
function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Small deterministic PRNG (mulberry32) shared by every player on the same day.
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function defaultDaily() {
  return {
    date: '',
    played: false,
    finished: false,
    lastFinishDate: '',
    score: 0,
    fruit: 0,
    length: 0,
    combo: 1,
    streak: 0,
    bestStreak: 0,
    bestScore: 0,
  };
}

function loadDaily() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(DAILY_KEY) || '{}') || {}; } catch (e) { saved = {}; }
  const out = defaultDaily();
  if (typeof saved.date === 'string' && DAILY_DATE_RE.test(saved.date)) out.date = saved.date;
  if (typeof saved.lastFinishDate === 'string' && DAILY_DATE_RE.test(saved.lastFinishDate)) {
    out.lastFinishDate = saved.lastFinishDate;
  }
  out.played = Boolean(saved.played);
  out.finished = Boolean(saved.finished);
  for (const key of ['score', 'fruit', 'length', 'combo', 'streak', 'bestStreak', 'bestScore']) {
    const n = Number(saved[key]);
    if (Number.isFinite(n) && n >= 0) out[key] = Math.floor(n);
  }
  out.combo = Math.max(1, out.combo);
  return out;
}

function saveDaily(d) {
  try { localStorage.setItem(DAILY_KEY, JSON.stringify(d)); } catch (e) { /* ignore */ }
}

const OPTIONS_KEY = 'classic-snake-3d-design';
function loadOptions() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) || '{}') || {}; } catch (e) { saved = {}; }
  const opts = { ...DEFAULT_OPTIONS, ...saved };
  if (!SNAKE_PALETTES[opts.snake]) opts.snake = DEFAULT_OPTIONS.snake;
  if (opts.fruit !== 'mixed' && !FRUIT_INFO[opts.fruit]) opts.fruit = DEFAULT_OPTIONS.fruit;
  if (!THEMES[opts.theme]) opts.theme = DEFAULT_OPTIONS.theme;
  opts.fruitCount = [1, 3, 5].includes(Number(opts.fruitCount)) ? Number(opts.fruitCount) : DEFAULT_OPTIONS.fruitCount;
  opts.mapSize = MAP_SIZES.includes(Number(opts.mapSize)) ? Number(opts.mapSize) : DEFAULT_OPTIONS.mapSize;
  opts.floor = opts.floor === 'custom' ? 'custom' : DEFAULT_OPTIONS.floor;
  return opts;
}
function saveOptions() {
  try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(state.options)); } catch (e) { /* ignore */ }
}

// Sound is a device preference rather than a look, so it lives apart from the
// Design Lab options (which are partly lobby-synced).
const SETTINGS_KEY = 'classic-snake-3d-settings';
const DEFAULT_SETTINGS = { muted: false, volume: 0.5, name: '', haptics: true };
const NAME_MAX = 12;
function sanitizePlayerName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}
function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch (e) { saved = {}; }
  const out = { ...DEFAULT_SETTINGS, ...saved };
  out.muted = Boolean(out.muted);
  out.volume = Number(out.volume);
  if (!Number.isFinite(out.volume)) out.volume = DEFAULT_SETTINGS.volume;
  out.volume = clamp(out.volume, 0, 1);
  out.name = typeof out.name === 'string' ? sanitizePlayerName(out.name) : '';
  out.haptics = out.haptics !== false;
  return out;
}
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (e) { /* ignore */ }
}

/* ═══════════════════════════════════════════════════════════════
   AUDIO — chiptune sound
   ═══════════════════════════════════════════════════════════════ */
const audio = {
  ctx: null,
  master: null,
  musicGain: null,
  muted: false,
  volume: 0.5,
  step: 0,
  nextNoteTime: 0,
  musicTimer: null,

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(ctx.destination);
    this.master = master;
    this.startMusic();
  },

  startMusic() {
    const ctx = this.ctx;
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.032;
    this.musicGain.connect(this.master);
    this.step = 0;
    this.nextNoteTime = ctx.currentTime + 0.25;
    this.musicTimer = setInterval(() => this.scheduleMusic(), 90);
  },

  scheduleMusic() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const stepDur = 0.225;
    const melody = [
      76, 0, 79, 0, 84, 0, 79, 0,
      76, 0, 74, 0, 72, 0, 74, 0,
      77, 0, 81, 0, 84, 0, 81, 0,
      79, 0, 83, 0, 86, 0, 79, 0,
    ];
    const bass = [48, 45, 41, 43];
    while (this.nextNoteTime < ctx.currentTime + 0.35) {
      const s = this.step % 32;
      const m = melody[s];
      if (m) this.note(m, this.nextNoteTime, 0.16, 'square', 0.022, this.musicGain);
      if (s % 4 === 0) {
        this.note(bass[Math.floor(s / 8) % 4], this.nextNoteTime, 0.32, 'triangle', 0.03, this.musicGain);
      }
      this.nextNoteTime += stepDur;
      this.step++;
    }
  },

  note(midi, when, dur, type, vol, dest) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), when + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(gain);
    gain.connect(dest || this.master);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  },

  tone(freq, dur, opts = {}) {
    if (!this.ctx || this.muted) return;
    const { type = 'square', vol = 0.08, to = null, delay = 0 } = opts;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  },

  eat(combo) {
    const notes = [659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98, 1760, 1975.53, 2093];
    const base = notes[Math.min(notes.length - 1, Math.max(0, combo - 1))];
    this.tone(base, 0.09, { type: 'square', vol: 0.075 });
    this.tone(base * 1.5, 0.14, { type: 'square', vol: 0.065, delay: 0.07 });
  },

  turn() {
    this.tone(340, 0.035, { type: 'triangle', vol: 0.035 });
  },

  boost() {
    this.tone(220, 0.2, { type: 'square', vol: 0.03, to: 520 });
  },

  death() {
    const seq = [659.25, 554.37, 466.16, 349.23];
    seq.forEach((f, i) => this.tone(f, 0.14, { type: 'square', vol: 0.075, delay: i * 0.13 }));
    this.tone(130.81, 0.55, { type: 'triangle', vol: 0.1, to: 65.41, delay: 0.52 });
  },

  beep(high = false) {
    this.tone(high ? 784 : 523.25, high ? 0.16 : 0.09, { type: 'square', vol: 0.05 });
  },

  click() {
    this.tone(440, 0.045, { type: 'square', vol: 0.025 });
  },

  achievement() {
    const seq = [659.25, 880, 1318.51];
    seq.forEach((f, i) => this.tone(f, 0.14, { type: 'square', vol: 0.06, delay: i * 0.09 }));
    this.tone(1760, 0.24, { type: 'triangle', vol: 0.05, delay: 0.27 });
  },

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  },

  setVolume(volume) {
    this.volume = clamp(Number(volume) || 0, 0, 1);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  },
};

/* ═══════════════════════════════════════════════════════════════
   STATE
   ═══════════════════════════════════════════════════════════════ */
const state = {
  mode: 'menu', // menu | countdown | playing | paused | dying | gameover
  snake: [],
  prevSnake: [],
  dir: { x: 0, z: -1 },
  turnQueue: [],
  pendingGrowth: 0,
  options: loadOptions(),
  foods: [],
  score: 0,
  best: loadBest(),
  bestBefore: 0,
  combo: 1,
  comboTimer: 0,
  bestCombo: 1,
  eaten: 0,
  maxLen: START_LEN,
  stepTimer: 0,
  stepDuration: BASE_STEP,
  visualT: 0,
  boostMeter: 1,
  boostHeld: false,
  boosting: false,
  boostLocked: false,
  countdown: 0,
  lastCount: 0,
  deathTimer: 0,
  deathReason: '',
  crashPos: new THREE.Vector3(),
  shake: 0,
  fovKick: 0,
  headPop: 0,
  comboPulse: 0,
  dangerLevel: -1,
  visualYaw: 0,
  prevVisualYaw: 0,
  roll: 0,
  cameraMode: 'fpv',
  cameraReady: false,
  time: 0,
  menuAngle: 0.6,
  settings: loadSettings(),
  stats: loadStats(),
  lastRecord: false,
  countdownHideTimer: null,
  designReturn: 'start',
  // Shared-fruit bookkeeping
  fruitSync: false,
  appliedWorldRev: -1,
  eatenLocally: new Map(),
  pendingMapSize: null,
  // Daily seeded challenge (solo, fixed rules, one attempt per local day)
  daily: { active: false, date: '', prevOptions: null, prevPendingMap: null, rng: Math.random },
  // Custom floor image (decoded + data URL + label)
  floorImage: null,
  floorSrc: '',
  floorName: '',
  floorThumb: '',
};

/* ═══════════════════════════════════════════════════════════════
   RENDERER / SCENE
   ═══════════════════════════════════════════════════════════════ */
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
const isCoarse = window.matchMedia('(pointer: coarse)').matches;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd7ecff, 46, 140);

const camera = new THREE.PerspectiveCamera(
  74,
  window.innerWidth / window.innerHeight,
  0.05,
  300
);
camera.position.set(16, 11, 0);
camera.lookAt(0, 0.3, 0);

/* ═══════════════════════════════════════════════════════════════
   LIGHTING
   ═══════════════════════════════════════════════════════════════ */
const hemi = new THREE.HemisphereLight(0xe9f6ff, 0x71944a, 0.95);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff1d0, 1.95);
sun.position.set(-24, 34, 24);
sun.castShadow = true;
sun.shadow.mapSize.set(isCoarse ? 1024 : 2048, isCoarse ? 1024 : 2048);
sun.shadow.camera.left = -19;
sun.shadow.camera.right = 19;
sun.shadow.camera.top = 19;
sun.shadow.camera.bottom = -19;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 80;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(sun.target);

const fill = new THREE.DirectionalLight(0xcfe7ff, 0.55);
fill.position.set(20, 14, -18);
scene.add(fill);

scene.add(new THREE.AmbientLight(0xffffff, 0.18));

/* ═══════════════════════════════════════════════════════════════
   TEXTURES
   ═══════════════════════════════════════════════════════════════ */
function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const glowTexture = makeGlowTexture();

function makeBoardTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cs = size / GRID;
  const light = '#f1e5c6';
  const dark = '#dbca9f';

  for (let z = 0; z < GRID; z++) {
    for (let x = 0; x < GRID; x++) {
      g.fillStyle = (x + z) % 2 === 0 ? light : dark;
      g.fillRect(x * cs, z * cs, cs, cs);
    }
  }

  // Custom floor: the whole image is drawn once inside every tile. The
  // checkerboard stays underneath so transparent PNGs still read as tiles.
  const floor = floorImageActive() ? state.floorImage : null;
  if (floor) {
    for (let z = 0; z < GRID; z++) {
      for (let x = 0; x < GRID; x++) {
        drawCoverImage(g, floor, x * cs, z * cs, cs, cs);
      }
    }
  }

  g.strokeStyle = floor ? 'rgba(30, 44, 26, 0.34)' : 'rgba(72, 92, 52, 0.26)';
  g.lineWidth = 2;
  for (let i = 0; i <= GRID; i++) {
    g.beginPath();
    g.moveTo(i * cs, 0);
    g.lineTo(i * cs, size);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i * cs);
    g.lineTo(size, i * cs);
    g.stroke();
  }

  G2Finish(g, size, cs);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function G2Finish(g, size, cs) {
  // tiny paper grain
  g.globalAlpha = 0.05;
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    g.fillStyle = Math.random() > 0.5 ? '#5b6a44' : '#ffffff';
    g.fillRect(x, y, 1.5, 1.5);
  }
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(60, 78, 44, 0.35)';
  g.lineWidth = 8;
  g.strokeRect(4, 4, size - 8, size - 8);
}

function makeGrassTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#79b956';
  g.fillRect(0, 0, size, size);
  const colors = ['#70ae4c', '#85c65d', '#6ba748', '#8dcd64', '#67a045'];
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    const x = Math.random() * size;
    const y = Math.random() * size;
    g.fillRect(x, y, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

/* ═══════════════════════════════════════════════════════════════
   SKY / SUN / CLOUDS
   ═══════════════════════════════════════════════════════════════ */
const sunDir = new THREE.Vector3(-0.52, 0.36, 0.55).normalize();
let skyMat = null;
{
  const geo = new THREE.SphereGeometry(180, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir },
      uZenith: { value: new THREE.Color(0x2b78d1) },
      uMid: { value: new THREE.Color(0x7dbff5) },
      uHorizon: { value: new THREE.Color(0xfaebc7) },
      uSunTint: { value: new THREE.Color(0xffc975) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunTint;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.46, 0.6, h));
        col = mix(col, uZenith, smoothstep(0.6, 0.96, h));

        float sunAmt = pow(max(dot(d, normalize(uSunDir)), 0.0), 120.0);
        col += uSunTint * sunAmt * 0.8;
        float haze = pow(max(0.0, 1.0 - abs(d.y)), 8.0);
        col += vec3(0.20, 0.17, 0.08) * haze * 0.12;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -100;
  scene.add(sky);
  skyMat = mat;
}

let sunSprite = null;
{
  sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xfff2c4,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    })
  );
  sunSprite.position.copy(sunDir).multiplyScalar(150);
  sunSprite.position.y += 12;
  sunSprite.scale.set(34, 34, 1);
  scene.add(sunSprite);
}

const clouds = [];
let cloudMat = null;
{
  let seed = 2481;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    flatShading: true,
    fog: true,
  });
  const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 7; i++) {
    const group = new THREE.Group();
    const puffs = 3 + ((rand() * 3) | 0);
    for (let p = 0; p < puffs; p++) {
      const puff = new THREE.Mesh(cloudGeo, cloudMat);
      puff.position.set((rand() - 0.5) * 6, (rand() - 0.5) * 1.6, (rand() - 0.5) * 3);
      puff.scale.set(2.6 + rand() * 2.4, 1.5 + rand() * 1.1, 2 + rand() * 1.6);
      group.add(puff);
    }
    const angle = rand() * Math.PI * 2;
    const radius = 34 + rand() * 40;
    group.position.set(
      Math.cos(angle) * radius,
      15 + rand() * 9,
      Math.sin(angle) * radius
    );
    group.rotation.y = rand() * Math.PI;
    group.userData.drift = 0.25 + rand() * 0.35;
    scene.add(group);
    clouds.push(group);
  }
}

/* ═══════════════════════════════════════════════════════════════
   GROUND / BOARD / RIM
   ═══════════════════════════════════════════════════════════════ */
let grassMat = null;
{
  grassMat = new THREE.MeshStandardMaterial({
    map: makeGrassTexture(),
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
  });
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), grassMat);
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.045;
  grass.receiveShadow = true;
  scene.add(grass);
}

let boardMat = null;
let boardMesh = null;
function buildBoard() {
  if (boardMesh) {
    scene.remove(boardMesh);
    boardMesh.geometry.dispose();
    if (boardMesh.material.map) boardMesh.material.map.dispose();
    boardMesh.material.dispose();
  }
  boardMat = new THREE.MeshStandardMaterial({
    map: makeBoardTexture(),
    // A custom floor image is shown untinted; the theme tint only applies to
    // the generated checkerboard.
    color: floorImageActive() ? 0xffffff : (THEMES[state.options.theme] || THEMES.garden).board,
    roughness: 0.96,
    metalness: 0,
  });
  boardMesh = new THREE.Mesh(new THREE.BoxGeometry(GRID, 0.18, GRID), boardMat);
  boardMesh.position.y = -0.09;
  boardMesh.receiveShadow = true;
  boardMesh.castShadow = true;
  scene.add(boardMesh);
}
buildBoard();

const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b6a45, roughness: 0.8, metalness: 0 });
const woodDarkMat = new THREE.MeshStandardMaterial({ color: 0x7c5134, roughness: 0.85, metalness: 0 });

function applyTheme(key) {
  const t = THEMES[key] || THEMES.garden;
  if (skyMat) {
    skyMat.uniforms.uZenith.value.setHex(t.zenith);
    skyMat.uniforms.uMid.value.setHex(t.mid);
    skyMat.uniforms.uHorizon.value.setHex(t.horizon);
    skyMat.uniforms.uSunTint.value.setHex(t.sunTint);
  }
  scene.fog.color.setHex(t.fog);
  scene.fog.near = t.fogNear;
  scene.fog.far = t.fogFar;
  hemi.color.setHex(t.hemiSky);
  hemi.groundColor.setHex(t.hemiGround);
  hemi.intensity = t.hemiInt;
  sun.color.setHex(t.sun);
  sun.intensity = t.sunInt;
  fill.color.setHex(t.fill);
  fill.intensity = t.fillInt;
  if (grassMat) grassMat.color.setHex(t.grass);
  if (boardMat) boardMat.color.setHex(floorImageActive() ? 0xffffff : t.board);
  woodMat.color.setHex(t.wood);
  woodDarkMat.color.setHex(t.woodDark);
  if (cloudMat) cloudMat.color.setHex(t.cloud);
  if (sunSprite) {
    sunSprite.material.color.setHex(t.sunSprite);
    sunSprite.material.opacity = t.sunSpriteOp;
  }
  renderer.toneMappingExposure = t.exposure;
}
let rimGroup = null;
function buildRim() {
  if (rimGroup) {
    scene.remove(rimGroup);
    const geos = new Set();
    rimGroup.traverse((o) => { if (o.isMesh) geos.add(o.geometry); });
    for (const g of geos) g.dispose();
  }
  rimGroup = new THREE.Group();
  scene.add(rimGroup);

  const railNS = new RoundedBoxGeometry(GRID + 0.9, 0.42, 0.5, 3, 0.07);
  const railEW = new RoundedBoxGeometry(0.5, 0.42, GRID + 0.9, 3, 0.07);
  const off = BOUND + 0.25;
  for (const sz of [-1, 1]) {
    const rail = new THREE.Mesh(railNS, woodMat);
    rail.position.set(0, 0.21, sz * off);
    rail.castShadow = true;
    rail.receiveShadow = true;
    rimGroup.add(rail);
  }
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(railEW, woodMat);
    rail.position.set(sx * off, 0.21, 0);
    rail.castShadow = true;
    rail.receiveShadow = true;
    rimGroup.add(rail);
  }

  const postGeo = new RoundedBoxGeometry(0.68, 0.72, 0.68, 3, 0.09);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, woodDarkMat);
      post.position.set(sx * off, 0.36, sz * off);
      post.castShadow = true;
      post.receiveShadow = true;
      rimGroup.add(post);
    }
  }

  // little end caps on the posts
  const capGeo = new THREE.BoxGeometry(0.78, 0.08, 0.78);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cap = new THREE.Mesh(capGeo, woodMat);
      cap.position.set(sx * off, 0.76, sz * off);
      cap.castShadow = true;
      rimGroup.add(cap);
    }
  }
}
buildRim();

/* ═══════════════════════════════════════════════════════════════
   GARDEN — trees, bushes, flowers, hills
   ═══════════════════════════════════════════════════════════════ */
let gardenGroup = null;
function buildGarden() {
  if (gardenGroup) {
    scene.remove(gardenGroup);
    const geos = new Set();
    const mats = new Set();
    gardenGroup.traverse((o) => {
      if (o.isMesh || o.isInstancedMesh) {
        geos.add(o.geometry);
        if (o.material) mats.add(o.material);
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
  }
  gardenGroup = new THREE.Group();
  scene.add(gardenGroup);

  const edge = HALF;
  let seed = 8129;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.16, 1.3, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5234, roughness: 1, flatShading: true });
  const canopyGeo = new THREE.IcosahedronGeometry(1, 0);
  const canopyMats = [
    new THREE.MeshStandardMaterial({ color: 0x4f9e3e, roughness: 0.95, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x62b34c, roughness: 0.95, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x3f8a34, roughness: 0.95, flatShading: true }),
  ];

  for (let i = 0; i < 21; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = edge + 5 + rand() * 22;
    let tx = Math.cos(angle) * radius;
    let tz = Math.sin(angle) * radius;
    // Keep the whole tree off the board, including the corner regions where
    // a radial distance would still land inside the square.
    const treeMargin = BOUND + 3.2;
    const reach = Math.max(Math.abs(tx), Math.abs(tz));
    if (reach < treeMargin) {
      const push = treeMargin / (reach || 1);
      tx *= push;
      tz *= push;
    }
    const x = tx;
    const z = tz;
    const s = 0.8 + rand() * 0.95;

    const group = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 0.65;
    trunk.castShadow = radius < edge + 14;
    group.add(trunk);

    const blobs = 2 + ((rand() * 2) | 0);
    for (let b = 0; b < blobs; b++) {
      const blob = new THREE.Mesh(canopyGeo, canopyMats[(rand() * canopyMats.length) | 0]);
      blob.position.set((rand() - 0.5) * 0.9, 1.45 + b * 0.45, (rand() - 0.5) * 0.9);
      const bs = 0.7 + rand() * 0.3;
      blob.scale.set(bs, bs * (0.85 + rand() * 0.25), bs);
      blob.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      blob.castShadow = radius < edge + 14;
      blob.receiveShadow = true;
      group.add(blob);
    }
    group.position.set(x, 0, z);
    group.scale.setScalar(s);
    group.rotation.y = rand() * Math.PI * 2;
    gardenGroup.add(group);
  }

  // bushes just outside the rim — placed along the four sides so none
  // can ever overlap the board (random angles could otherwise land on it)
  for (let i = 0; i < 14; i++) {
    const side = (rand() * 4) | 0;
    const radius = edge + 2.4 + rand() * 2.2;
    const along = (rand() - 0.5) * edge * 0.5;
    let x = 0;
    let z = 0;
    if (side === 0) { x = along; z = radius; }
    else if (side === 1) { x = radius; z = along; }
    else if (side === 2) { x = along; z = -radius; }
    else { x = -radius; z = along; }
    const bush = new THREE.Mesh(canopyGeo, canopyMats[(rand() * canopyMats.length) | 0]);
    bush.position.set(x, 0.22, z);
    bush.scale.set(0.45 + rand() * 0.35, 0.35 + rand() * 0.25, 0.45 + rand() * 0.35);
    bush.rotation.y = rand() * Math.PI;
    bush.castShadow = true;
    bush.receiveShadow = true;
    gardenGroup.add(bush);
  }

  // flowers — decorative only, so keep them strictly outside the board.
  // A circular radius is not enough: the corner of the square board reaches
  // further out than its edge, which is how flowers ended up on the map.
  const flowerGeo = new THREE.IcosahedronGeometry(0.08, 0);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: false });
  const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, 110);
  const dummy = new THREE.Object3D();
  const flowerColors = [0xffffff, 0xffd75e, 0xff8fb0, 0xd8a3ff];
  const cTmp = new THREE.Color();
  const flowerMargin = BOUND + 1.2;
  for (let i = 0; i < 110; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = flowerMargin + rand() * 19;
    let fx = Math.cos(angle) * radius;
    let fz = Math.sin(angle) * radius;
    // A point is outside the square only when one coordinate clears the
    // fence. Push diagonal points outward until that is true.
    const reach = Math.max(Math.abs(fx), Math.abs(fz));
    if (reach < flowerMargin) {
      const push = flowerMargin / (reach || 1);
      fx *= push;
      fz *= push;
    }
    dummy.position.set(fx, 0.05, fz);
    dummy.scale.setScalar(0.7 + rand() * 0.8);
    dummy.rotation.y = rand() * Math.PI;
    dummy.updateMatrix();
    flowerMesh.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(flowerColors[(rand() * flowerColors.length) | 0]);
    flowerMesh.setColorAt(i, cTmp);
  }
  flowerMesh.instanceColor.needsUpdate = true;
  flowerMesh.receiveShadow = true;
  gardenGroup.add(flowerMesh);

  // distant hills
  const hillMats = [
    new THREE.MeshStandardMaterial({ color: 0x8cc66d, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x78b45c, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x9bd47c, roughness: 1, flatShading: true }),
  ];
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + rand() * 0.4;
    const radius = edge * 2 + 50 + rand() * 24;
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), hillMats[i % hillMats.length]);
    hill.scale.set(26 + rand() * 20, 9 + rand() * 7, 18 + rand() * 14);
    hill.position.set(Math.cos(angle) * radius, -2.5, Math.sin(angle) * radius);
    hill.rotation.y = rand() * Math.PI;
    gardenGroup.add(hill);
  }
}
buildGarden();

/* ═══════════════════════════════════════════════════════════════
   BOARD SIZE — shared by the whole lobby
   ═══════════════════════════════════════════════════════════════ */
function updateShadowBounds() {
  const extent = BOUND + 7;
  sun.shadow.camera.left = -extent;
  sun.shadow.camera.right = extent;
  sun.shadow.camera.top = extent;
  sun.shadow.camera.bottom = -extent;
  sun.shadow.camera.updateProjectionMatrix();
}

function updateMapLabel() {
  if (mapSizeLabel) mapSizeLabel.textContent = `${GRID} × ${GRID}`;
}

function setGridSize(size) {
  const next = MAP_SIZES.includes(Number(size)) ? Number(size) : GRID;
  if (next === GRID) return false;
  GRID = next;
  HALF = (GRID - 1) / 2;
  BOUND = GRID / 2;
  buildBoard();
  buildRim();
  buildGarden();
  updateShadowBounds();
  updateMapLabel();
  state.cameraReady = false;
  state.appliedWorldRev = -1;
  if (state.mode === 'menu') resetGame();
  return true;
}

// Resizing is instant on the title screen; mid-run it is deferred until the
// next run so a snake can never end up outside the board.
function applyMapSize(size) {
  const next = MAP_SIZES.includes(Number(size)) ? Number(size) : GRID;
  if (next === GRID) {
    state.pendingMapSize = null;
    return;
  }
  if (state.mode === 'menu') {
    state.pendingMapSize = null;
    setGridSize(next);
  } else {
    state.pendingMapSize = next;
  }
}

/* ═══════════════════════════════════════════════════════════════
   CUSTOM FLOOR — one image per tile
   ═══════════════════════════════════════════════════════════════ */
const FLOOR_KEY = 'classic-snake-3d-floor';
const FLOOR_MAX_PX = 512;

function floorImageActive() {
  const img = state.floorImage;
  return state.options.floor === 'custom' && !!img && img.complete && img.naturalWidth > 0;
}

// Fill a rect with an image using object-fit: cover semantics, so each tile
// shows one complete (center-cropped) copy without stretching it.
function drawCoverImage(ctx, img, dx, dy, dw, dh) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const ir = iw / ih;
  const cr = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (ir > cr) {
    sw = ih * cr;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / cr;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function setFloorStatus(message, isError = false) {
  if (!floorStatusEl) return;
  floorStatusEl.textContent = message;
  floorStatusEl.classList.toggle('error', Boolean(isError));
}

function shortFloorName(name) {
  const text = String(name || 'MY IMAGE').replace(/\s+/g, ' ').trim();
  return text.length > 24 ? text.slice(0, 21) + '…' : text;
}

// Shrink the image before saving it: 512px is plenty for a tile texture and
// keeps the data URL inside the localStorage budget.
function downscaleFloorImage(img) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) throw new Error('empty image');
  const scale = Math.min(1, FLOOR_MAX_PX / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * scale));
  const h = Math.max(1, Math.round(ih * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  // Throws if a remote image tainted the canvas (host without CORS headers).
  let src = c.toDataURL('image/webp', 0.85);
  if (src.length > 700000) src = c.toDataURL('image/jpeg', 0.82);
  return src;
}

function floorThumbnail(img) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  drawCoverImage(g, img, 0, 0, 64, 64);
  try { return c.toDataURL('image/webp', 0.8); } catch (e) { return ''; }
}

function saveFloorImage(src, name) {
  try {
    localStorage.setItem(FLOOR_KEY, JSON.stringify({ src, name }));
    return true;
  } catch (e) {
    return false;
  }
}

function installFloorImage(src, name, { persist = true, activate = true } = {}) {
  state.floorSrc = src;
  state.floorName = name;
  if (activate) {
    state.options.floor = 'custom';
    saveOptions();
  }

  const saved = !persist || saveFloorImage(src, name);
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    // A newer upload or a remove may have replaced this one while decoding.
    if (state.floorSrc !== src) return;
    state.floorImage = img;
    state.floorThumb = floorThumbnail(img);
    if (state.options.floor === 'custom') {
      buildBoard();
      setFloorStatus(
        saved
          ? `${shortFloorName(name)} · one image per tile`
          : 'Using this image for now — too large to save on this device.',
        !saved
      );
    }
    updateDesignUI();
  };
  img.onerror = () => setFloorStatus('Could not decode that image.', true);
  img.src = src;
}

function loadFloorFile(file) {
  if (!file) return;
  if (!file.type || !file.type.startsWith('image/')) {
    setFloorStatus('Pick an image file (PNG, JPG, WebP, GIF).', true);
    return;
  }
  setFloorStatus('Reading image…');
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      try {
        installFloorImage(downscaleFloorImage(img), file.name || 'MY IMAGE');
      } catch (e) {
        setFloorStatus('That image could not be read.', true);
      }
    };
    img.onerror = () => setFloorStatus('That file is not a readable image.', true);
    img.src = reader.result;
  };
  reader.onerror = () => setFloorStatus('Could not read that file.', true);
  reader.readAsDataURL(file);
}

function loadFloorUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) {
    setFloorStatus('Paste an image URL first.', true);
    return;
  }
  let url;
  try {
    url = new URL(value, window.location.href);
  } catch (e) {
    setFloorStatus('That is not a valid URL.', true);
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    setFloorStatus('Only http(s) image URLs are supported.', true);
    return;
  }
  setFloorStatus('Loading image…');
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    let src;
    try {
      // Throws if the host served the image without CORS headers.
      src = downscaleFloorImage(img);
    } catch (e) {
      setFloorStatus('That host blocks image access — download it and upload the file.', true);
      return;
    }
    let name = 'URL IMAGE';
    try {
      name = decodeURIComponent(url.pathname.split('/').pop() || '') || name;
    } catch (e) { /* keep the fallback name */ }
    installFloorImage(src, name);
  };
  img.onerror = () => setFloorStatus('Could not load that URL (blocked or not an image).', true);
  img.src = url.href;
}

function setFloorMode(mode) {
  if (mode === 'custom' && !state.floorSrc) return;
  if (state.options.floor === mode) return;
  state.options.floor = mode;
  saveOptions();
  buildBoard();
  updateDesignUI();
  setFloorStatus(mode === 'custom'
    ? `${shortFloorName(state.floorName)} · one image per tile`
    : 'CHECKER · CLASSIC TILE FLOOR');
  audio.click();
}

function removeFloorImage() {
  state.floorSrc = '';
  state.floorName = '';
  state.floorImage = null;
  state.floorThumb = '';
  state.options.floor = 'checker';
  try { localStorage.removeItem(FLOOR_KEY); } catch (e) { /* ignore */ }
  saveOptions();
  buildBoard();
  updateDesignUI();
  setFloorStatus('Custom floor removed.');
  audio.click();
}

function initFloor() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(FLOOR_KEY) || 'null'); } catch (e) { saved = null; }
  if (saved && typeof saved.src === 'string' && /^data:image\//.test(saved.src)) {
    installFloorImage(saved.src, typeof saved.name === 'string' && saved.name ? saved.name : 'MY IMAGE', {
      persist: false,
      activate: state.options.floor === 'custom',
    });
    return;
  }
  if (state.options.floor === 'custom') {
    state.options.floor = 'checker';
    saveOptions();
  }
}


/* ═══════════════════════════════════════════════════════════════
   SNAKE
   ═══════════════════════════════════════════════════════════════ */
const segGeo = new RoundedBoxGeometry(0.84, 0.5, 0.84, 3, 0.11);
const bodyMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  roughness: 0.55,
  metalness: 0.03,
});
const bodyMesh = new THREE.InstancedMesh(segGeo, bodyMat, MAX_LEN);
bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
bodyMesh.frustumCulled = false;
bodyMesh.count = 0;
bodyMesh.castShadow = true;
bodyMesh.receiveShadow = true;
scene.add(bodyMesh);

const bodyPalette = { a: new THREE.Color(), b: new THREE.Color(), c: new THREE.Color() };
function applySnakePalette(name) {
  const p = SNAKE_PALETTES[name] || SNAKE_PALETTES.classic;
  bodyPalette.a.setHex(p.colors[0]);
  bodyPalette.b.setHex(p.colors[1]);
  bodyPalette.c.setHex(p.colors[2]);
  for (let i = 0; i < MAX_LEN; i++) {
    const u = Math.min(1, i / 55);
    const col = (i % 2 === 0 ? bodyPalette.a : bodyPalette.b).clone();
    col.lerp(bodyPalette.c, u * 0.55);
    bodyMesh.setColorAt(i, col);
  }
  if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;
  headMesh.material.color.setHex(p.head);
}

const headGroup = new THREE.Group();
const headMat = new THREE.MeshStandardMaterial({ color: 0x74cf55, roughness: 0.5, metalness: 0.03 });
const headMesh = new THREE.Mesh(
  new RoundedBoxGeometry(0.9, 0.58, 0.9, 3, 0.13),
  headMat
);
headMesh.castShadow = true;
headMesh.receiveShadow = true;
headMesh.scale.setScalar(1.08);
headGroup.add(headMesh);

const eyeWhites = [];
const pupilMeshes = [];
const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfffdf2, roughness: 0.45 });
const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1d2b16 });
for (const sx of [-1, 1]) {
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), eyeWhiteMat);
  eye.position.set(sx * 0.19, 0.15, -0.34);
  headGroup.add(eye);
  eyeWhites.push(eye);

  const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), pupilMat);
  pupil.position.set(sx * 0.19, 0.15, -0.425);
  headGroup.add(pupil);
  pupilMeshes.push(pupil);
}

const tongue = new THREE.Mesh(
  new THREE.BoxGeometry(0.07, 0.035, 0.3),
  new THREE.MeshBasicMaterial({ color: 0xd9453d })
);
tongue.position.set(0, -0.09, -0.53);
headGroup.add(tongue);
scene.add(headGroup);

/* ── other players' snakes (instanced, packed per frame) ───── */
const MAX_REMOTE_PLAYERS = 16;
const MAX_REMOTE_SEGMENTS = 96;
const remoteBodyMesh = new THREE.InstancedMesh(
  segGeo,
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.03 }),
  MAX_REMOTE_PLAYERS * MAX_REMOTE_SEGMENTS
);
remoteBodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
remoteBodyMesh.frustumCulled = false;
remoteBodyMesh.castShadow = true;
remoteBodyMesh.receiveShadow = true;
remoteBodyMesh.count = 0;
scene.add(remoteBodyMesh);

const remoteHeadMesh = new THREE.InstancedMesh(
  new RoundedBoxGeometry(0.9, 0.58, 0.9, 3, 0.13),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.03 }),
  MAX_REMOTE_PLAYERS
);
remoteHeadMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
remoteHeadMesh.frustumCulled = false;
remoteHeadMesh.castShadow = true;
remoteHeadMesh.receiveShadow = true;
remoteHeadMesh.count = 0;
scene.add(remoteHeadMesh);

const remoteDummy = new THREE.Object3D();
const remoteColor = new THREE.Color();
const remoteColorDeep = new THREE.Color();
const remoteYaw = new Map();
let remoteSnapshot = [];
let netTimer = 0;

/* ═══════════════════════════════════════════════════════════════
   FRUIT — shared templates per skin
   ═══════════════════════════════════════════════════════════════ */
const MAT = {
  appleRed: new THREE.MeshStandardMaterial({ color: 0xd63f37, roughness: 0.36, metalness: 0.06 }),
  orange: new THREE.MeshStandardMaterial({ color: 0xf08a2a, roughness: 0.48, metalness: 0.04 }),
  banana: new THREE.MeshStandardMaterial({ color: 0xf2cf3a, roughness: 0.55, metalness: 0.02 }),
  berry: new THREE.MeshStandardMaterial({ color: 0x8f3fc4, roughness: 0.4, metalness: 0.05 }),
  berryLight: new THREE.MeshStandardMaterial({ color: 0xb166e0, roughness: 0.4, metalness: 0.05 }),
  melon: new THREE.MeshStandardMaterial({ color: 0x6dbb4a, roughness: 0.55, metalness: 0.02 }),
  melonStripe: new THREE.MeshStandardMaterial({ color: 0x3f8030, roughness: 0.6, metalness: 0.02 }),
  cherry: new THREE.MeshStandardMaterial({ color: 0xd8324a, roughness: 0.34, metalness: 0.06 }),
  stem: new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 }),
  stemGreen: new THREE.MeshStandardMaterial({ color: 0x4f8f36, roughness: 0.8 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x4fa33c, roughness: 0.75, flatShading: true }),
  shine: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42 }),
};

function fruitMesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function addStemLeaf(g, leafScale = 1) {
  const stem = fruitMesh(new THREE.CylinderGeometry(0.02, 0.032, 0.17, 5), MAT.stem, 0, 0.32, 0);
  stem.rotation.z = 0.16;
  g.add(stem);
  const leaf = fruitMesh(new THREE.SphereGeometry(0.11 * leafScale, 7, 5), MAT.leaf, 0.14, 0.39, 0);
  leaf.scale.set(1.5, 0.28, 0.7);
  leaf.rotation.z = -0.4;
  g.add(leaf);
}

function addShine(g, x = -0.11, y = 0.12, z = -0.22) {
  const shine = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), MAT.shine);
  shine.position.set(x, y, z);
  g.add(shine);
}

function buildApple() {
  const g = new THREE.Group();
  const body = fruitMesh(new THREE.SphereGeometry(0.32, 14, 12), MAT.appleRed);
  body.scale.set(1, 0.92, 1);
  g.add(body);
  addStemLeaf(g);
  addShine(g);
  return g;
}

function buildOrange() {
  const g = new THREE.Group();
  const body = fruitMesh(new THREE.SphereGeometry(0.3, 14, 12), MAT.orange);
  body.scale.set(1, 0.96, 1);
  g.add(body);
  const dimple = fruitMesh(new THREE.SphereGeometry(0.035, 6, 5), MAT.stemGreen, 0, 0.29, 0);
  g.add(dimple);
  const leaf = fruitMesh(new THREE.SphereGeometry(0.1, 7, 5), MAT.leaf, 0.13, 0.33, 0);
  leaf.scale.set(1.4, 0.26, 0.65);
  leaf.rotation.z = -0.35;
  g.add(leaf);
  addShine(g, -0.1, 0.1, -0.21);
  return g;
}

function buildBanana() {
  const g = new THREE.Group();
  const sub = new THREE.Group();
  const R = 0.22;
  const arc = Math.PI * 0.95;
  sub.add(fruitMesh(new THREE.TorusGeometry(R, 0.07, 8, 16, arc), MAT.banana));
  const capGeo = new THREE.SphereGeometry(0.032, 6, 5);
  sub.add(fruitMesh(capGeo, MAT.stem, R, 0, 0));
  sub.add(fruitMesh(capGeo, MAT.stem, R * Math.cos(arc), R * Math.sin(arc), 0));
  const greenTip = fruitMesh(new THREE.CylinderGeometry(0.028, 0.04, 0.1, 6), MAT.stemGreen, R, -0.03, 0);
  greenTip.rotation.z = Math.PI / 2;
  sub.add(greenTip);
  sub.rotation.z = Math.PI * 0.55;
  g.add(sub);
  addShine(sub, R * 0.5, -R * 0.55, -0.05);
  return g;
}

function buildBerry() {
  const g = new THREE.Group();
  const balls = [
    [0, 0.04, 0, 0.17, MAT.berry],
    [-0.14, -0.04, 0.02, 0.13, MAT.berryLight],
    [0.15, -0.02, -0.03, 0.14, MAT.berry],
    [-0.05, -0.13, -0.06, 0.12, MAT.berryLight],
    [0.06, 0.12, 0.02, 0.11, MAT.berry],
  ];
  for (const [x, y, z, r, mat] of balls) {
    g.add(fruitMesh(new THREE.SphereGeometry(r, 10, 8), mat, x, y, z));
  }
  const leaf = fruitMesh(new THREE.SphereGeometry(0.1, 7, 5), MAT.leaf, 0, 0.25, 0);
  leaf.scale.set(1.3, 0.28, 1.3);
  g.add(leaf);
  addShine(g, -0.08, 0.12, -0.12);
  return g;
}

function buildMelon() {
  const g = new THREE.Group();
  const body = fruitMesh(new THREE.SphereGeometry(0.3, 14, 12), MAT.melon);
  body.scale.set(1, 0.9, 1);
  g.add(body);
  const stripeGeo = new THREE.SphereGeometry(0.305, 12, 10);
  for (let k = 0; k < 4; k++) {
    const stripe = new THREE.Mesh(stripeGeo, MAT.melonStripe);
    stripe.scale.set(0.1, 0.9, 1.005);
    stripe.rotation.y = k * (Math.PI / 4);
    stripe.castShadow = false;
    g.add(stripe);
  }
  const stem = fruitMesh(new THREE.CylinderGeometry(0.02, 0.03, 0.1, 5), MAT.stemGreen, 0, 0.28, 0);
  g.add(stem);
  addShine(g, -0.1, 0.1, -0.2);
  return g;
}

function buildCherry() {
  const g = new THREE.Group();
  g.add(fruitMesh(new THREE.SphereGeometry(0.17, 12, 10), MAT.cherry, -0.13, -0.02, 0));
  g.add(fruitMesh(new THREE.SphereGeometry(0.15, 12, 10), MAT.cherry, 0.14, 0.01, 0.02));
  const stemGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.26, 5);
  const s1 = fruitMesh(stemGeo, MAT.stemGreen, -0.11, 0.2, 0);
  s1.rotation.z = 0.5;
  g.add(s1);
  const s2 = fruitMesh(stemGeo, MAT.stemGreen, 0.12, 0.21, 0);
  s2.rotation.z = -0.45;
  g.add(s2);
  const leaf = fruitMesh(new THREE.SphereGeometry(0.09, 7, 5), MAT.leaf, 0.02, 0.34, 0);
  leaf.scale.set(1.4, 0.28, 0.7);
  leaf.rotation.z = -0.2;
  g.add(leaf);
  addShine(g, -0.17, 0.05, -0.12);
  addShine(g, 0.1, 0.08, -0.11);
  return g;
}

const FRUIT_BUILDERS = {
  apple: buildApple,
  orange: buildOrange,
  banana: buildBanana,
  berry: buildBerry,
  melon: buildMelon,
  cherry: buildCherry,
};
const fruitTemplates = {};
function getFruitTemplate(kind) {
  if (!fruitTemplates[kind]) {
    fruitTemplates[kind] = (FRUIT_BUILDERS[kind] || buildApple)();
  }
  return fruitTemplates[kind];
}

const MAX_FRUITS = 5;
const fruitLayer = new THREE.Group();
scene.add(fruitLayer);
const fruitSlots = [];
for (let i = 0; i < MAX_FRUITS; i++) {
  const slot = new THREE.Group();
  slot.visible = false;
  slot.userData.kind = null;
  fruitLayer.add(slot);
  fruitSlots.push(slot);
}

function setFruitSlotKind(slot, kind) {
  if (slot.userData.kind === kind) return;
  slot.userData.kind = kind;
  for (const child of [...slot.children]) slot.remove(child);
  const tpl = getFruitTemplate(kind);
  for (const child of tpl.children) slot.add(child.clone());
}

/* ═══════════════════════════════════════════════════════════════
   CONFETTI PARTICLES
   ═══════════════════════════════════════════════════════════════ */
const MAX_PARTICLES = 500;
const pPos = new Float32Array(MAX_PARTICLES * 3);
const pCol = new Float32Array(MAX_PARTICLES * 3);
const pBase = new Float32Array(MAX_PARTICLES * 3);
const pVel = new Float32Array(MAX_PARTICLES * 3);
const pLife = new Float32Array(MAX_PARTICLES);
const pMaxLife = new Float32Array(MAX_PARTICLES);
let pCursor = 0;

for (let i = 0; i < MAX_PARTICLES; i++) pPos[i * 3 + 1] = -500;

const particleGeo = new THREE.BufferGeometry();
particleGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
particleGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const particleMat = new THREE.PointsMaterial({
  size: 9,
  sizeAttenuation: false,
  vertexColors: true,
  transparent: true,
  opacity: 0.95,
  depthWrite: false,
  toneMapped: false,
});
const particles = new THREE.Points(particleGeo, particleMat);
particles.frustumCulled = false;
scene.add(particles);

const tmpColor = new THREE.Color();
function spawnParticles(x, y, z, count, colors, speed) {
  for (let n = 0; n < count; n++) {
    const i = pCursor;
    pCursor = (pCursor + 1) % MAX_PARTICLES;
    let dx = Math.random() * 2 - 1;
    let dy = Math.random() * 2 - 1;
    let dz = Math.random() * 2 - 1;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= len; dy /= len; dz /= len;
    const sp = speed * (0.25 + Math.random() * 0.9);

    pPos[i * 3] = x + dx * 0.15;
    pPos[i * 3 + 1] = y + dy * 0.15;
    pPos[i * 3 + 2] = z + dz * 0.15;
    pVel[i * 3] = dx * sp;
    pVel[i * 3 + 1] = dy * sp + speed * 0.28;
    pVel[i * 3 + 2] = dz * sp;

    tmpColor.setHex(colors[(Math.random() * colors.length) | 0]);
    pBase[i * 3] = tmpColor.r;
    pBase[i * 3 + 1] = tmpColor.g;
    pBase[i * 3 + 2] = tmpColor.b;
    pCol[i * 3] = tmpColor.r;
    pCol[i * 3 + 1] = tmpColor.g;
    pCol[i * 3 + 2] = tmpColor.b;

    pMaxLife[i] = 0.55 + Math.random() * 0.9;
    pLife[i] = pMaxLife[i];
  }
}

function updateParticles(dt) {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    if (pLife[i] <= 0) {
      pPos[i * 3 + 1] = -500;
      continue;
    }
    pVel[i * 3 + 1] -= 5.2 * dt;
    pVel[i * 3] *= 1 - 0.8 * dt;
    pVel[i * 3 + 2] *= 1 - 0.8 * dt;
    pPos[i * 3] += pVel[i * 3] * dt;
    pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
    pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;

    pCol[i * 3] = pBase[i * 3];
    pCol[i * 3 + 1] = pBase[i * 3 + 1];
    pCol[i * 3 + 2] = pBase[i * 3 + 2];
  }
  particleGeo.attributes.position.needsUpdate = true;
  particleGeo.attributes.color.needsUpdate = true;
}

/* ═══════════════════════════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════════════════════════ */
const cellToWorld = (cell) => ({
  x: (cell.x - HALF) * CELL,
  z: (cell.z - HALF) * CELL,
});

/* ═══════════════════════════════════════════════════════════════
   GAME SETUP / RESET
   ═══════════════════════════════════════════════════════════════ */
// The daily challenge swaps in a seeded PRNG; everything else uses Math.random.
function gameRandom() {
  return state.daily.active && state.daily.rng ? state.daily.rng() : Math.random();
}

function pickFruitKind() {
  const f = state.options.fruit;
  if (f === 'mixed') return FRUIT_KINDS[(gameRandom() * FRUIT_KINDS.length) | 0];
  return FRUIT_INFO[f] ? f : 'apple';
}

// True while the relay is connected. From then on the server owns fruit
// positions, kinds and count, so every snake in the lobby races for the same
// fruit instead of eating its own private copy.
function fruitSyncActive() {
  // hasWorld is false against an older movement-only relay, so the client
  // keeps its own fruit instead of waiting for a board that never arrives.
  return !state.daily.active && net.status === 'online' && net.hasWorld;
}

function resolveFruitKind(kind) {
  const chosen = state.options.fruit;
  if (chosen !== 'mixed') return FRUIT_INFO[chosen] ? chosen : 'apple';
  return FRUIT_INFO[kind] ? kind : 'apple';
}

function applyServerFruits(serverFruits) {
  const now = performance.now();
  for (const [id, at] of state.eatenLocally) {
    if (now - at > 2500) state.eatenLocally.delete(id);
  }

  const serverIds = new Set();
  const next = [];
  for (const raw of serverFruits) {
    const id = Number(raw.id);
    if (!Number.isFinite(id)) continue;
    serverIds.add(id);
    // Hide fruit this client just ate until the relay confirms its removal.
    if (state.eatenLocally.has(id)) continue;
    const existing = state.foods.find((fruit) => fruit.id === id);
    next.push({
      id,
      x: clamp(Math.round(Number(raw.x)), 0, GRID - 1),
      z: clamp(Math.round(Number(raw.z)), 0, GRID - 1),
      kind: resolveFruitKind(raw.kind),
      pop: existing ? (existing.pop ?? 0) : 1,
    });
  }
  for (const id of [...state.eatenLocally.keys()]) {
    if (!serverIds.has(id)) state.eatenLocally.delete(id);
  }
  state.foods = next;
}

function syncFruitSource() {
  if (fruitSyncActive()) {
    state.fruitSync = true;
    const rev = net.worldRev;
    if (rev !== state.appliedWorldRev) {
      state.appliedWorldRev = rev;
      applyServerFruits(net.fruits);
    }
  } else if (state.fruitSync || state.foods.some((fruit) => fruit.id !== undefined)) {
    // The relay went away mid-run: keep playing on a private board.
    state.fruitSync = false;
    state.appliedWorldRev = -1;
    state.eatenLocally.clear();
    for (const fruit of state.foods) delete fruit.id;
    syncFruitCount();
  }
}

function occupyFruits(set) {
  for (const f of state.foods) set.add(f.x * GRID + f.z);
}

function pickFruitCell(first, occupied) {
  const head = state.snake[0] || { x: HALF, z: HALF };
  if (first) {
    const fx = HALF;
    const fz = HALF - 3;
    if (!occupied.has(fx * GRID + fz)) return { x: fx, z: fz };
  }
  let fx = HALF;
  let fz = HALF - 3;
  let ok = false;
  for (let tries = 0; tries < 500; tries++) {
    fx = (gameRandom() * GRID) | 0;
    fz = (gameRandom() * GRID) | 0;
    const dist = Math.abs(fx - head.x) + Math.abs(fz - head.z);
    if (!occupied.has(fx * GRID + fz) && dist >= 5) { ok = true; break; }
  }
  if (!ok) {
    for (let tries = 0; tries < 300; tries++) {
      fx = (gameRandom() * GRID) | 0;
      fz = (gameRandom() * GRID) | 0;
      if (!occupied.has(fx * GRID + fz)) break;
    }
  }
  return { x: fx, z: fz };
}

function spawnFruit(first = false) {
  if (fruitSyncActive()) return null;
  if (state.foods.length >= MAX_FRUITS) return null;
  const occupied = new Set(state.snake.map((c) => c.x * GRID + c.z));
  occupyFruits(occupied);
  const cell = pickFruitCell(first, occupied);
  const fruit = { x: cell.x, z: cell.z, kind: pickFruitKind(), pop: 1 };
  state.foods.push(fruit);
  return fruit;
}

function resetFruits() {
  state.foods = [];
  state.eatenLocally.clear();
  state.appliedWorldRev = -1;
  if (fruitSyncActive()) return;
  const count = clamp(state.options.fruitCount, 1, MAX_FRUITS);
  for (let i = 0; i < count; i++) spawnFruit(i === 0);
}

function syncFruitCount() {
  // Online, the relay decides how many fruits sit on the shared board.
  if (fruitSyncActive()) return;
  const count = clamp(state.options.fruitCount, 1, MAX_FRUITS);
  while (state.foods.length < count) {
    if (!spawnFruit(false)) break;
  }
  if (state.foods.length > count) state.foods.length = count;
  if (state.options.fruit !== 'mixed') {
    for (const f of state.foods) f.kind = state.options.fruit;
  }
}

function resetGame() {
  state.snake = [];
  const hx = HALF;
  const hz = HALF + 7;
  for (let i = 0; i < START_LEN; i++) {
    state.snake.push({ x: hx, z: hz + i });
  }
  state.prevSnake = state.snake.map((c) => ({ ...c }));
  state.dir = { x: 0, z: -1 };
  state.visualYaw = 0;
  state.prevVisualYaw = 0;
  state.roll = 0;
  state.turnQueue = [];
  state.pendingGrowth = 0;
  state.score = 0;
  state.bestBefore = state.best;
  state.combo = 1;
  state.comboTimer = 0;
  state.bestCombo = 1;
  state.eaten = 0;
  state.maxLen = START_LEN;
  state.stepTimer = 0;
  state.visualT = 0;
  state.stepDuration = BASE_STEP;
  state.boostMeter = 1;
  state.boostHeld = false;
  state.boosting = false;
  state.boostLocked = false;
  state.deathTimer = 0;
  state.deathReason = '';
  state.lastRecord = false;
  state.shake = 0;
  state.fovKick = 0;
  state.headPop = 0;
  state.comboPulse = 0;
  state.dangerLevel = -1;
  state.countdown = 0;
  state.lastCount = 0;
  resetFruits();
  popupsEl.innerHTML = '';
  comboBadge.classList.remove('show');
  updateHUD();
}

/* ═══════════════════════════════════════════════════════════════
   HUD / SCREENS
   ═══════════════════════════════════════════════════════════════ */
const ui = { score: '', best: '', length: '', speed: '', boost: '', combo: '' };

function setText(el, value, key) {
  if (key && ui[key] === value) return;
  if (key) ui[key] = value;
  el.textContent = value;
}

function updateCamLabel() {
  camLabel.textContent = state.cameraMode === 'chase' ? 'VIEW · FOLLOW' : 'VIEW · FPV';
}

function showScreen(name) {
  for (const key of Object.keys(screens)) {
    screens[key].classList.toggle('active', key === name);
  }
}

/* ═══════════════════════════════════════════════════════════════
   DESIGN LAB UI
   ═══════════════════════════════════════════════════════════════ */
const designRefs = { built: false, snake: {}, fruit: {}, count: {}, map: {}, theme: {}, floor: {}, haptic: {} };

function makeDesignButton(className, value, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.dataset.value = String(value);
  b.setAttribute('aria-label', label);
  b.innerHTML = label;
  b.addEventListener('click', onClick);
  return b;
}

function ensureDesignUI() {
  if (designRefs.built) return;
  designRefs.built = true;

  for (const [key, p] of Object.entries(SNAKE_PALETTES)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.value = key;
    b.setAttribute('aria-label', 'Snake color ' + p.name);
    b.title = p.name;
    b.style.setProperty('--sw-a', hexCss(p.colors[0]));
    b.style.setProperty('--sw-b', hexCss(p.colors[1]));
    b.style.setProperty('--sw-c', hexCss(p.colors[2]));
    b.innerHTML = `<span class="swatch-fill"></span><span class="swatch-name">${p.name}</span>`;
    b.addEventListener('click', () => setOption('snake', key));
    snakeOptionsEl.appendChild(b);
    designRefs.snake[key] = b;
  }

  const fruitChoices = [['mixed', 'MIXED'], ...FRUIT_KINDS.map((k) => [k, FRUIT_INFO[k].name])];
  for (const [key, name] of fruitChoices) {
    const b = makeDesignButton('chip', key, name, () => setOption('fruit', key));
    if (key !== 'mixed') b.style.setProperty('--chip', FRUIT_INFO[key].map);
    else b.style.setProperty('--chip', 'linear-gradient(90deg,#d9453d,#f5d23c,#6dbb4a,#a24bd6)');
    fruitOptionsEl.appendChild(b);
    designRefs.fruit[key] = b;
  }

  for (const n of [1, 3, 5]) {
    const b = makeDesignButton('seg', n, String(n), () => setOption('fruitCount', n));
    countOptionsEl.appendChild(b);
    designRefs.count[n] = b;
  }

  for (const n of MAP_SIZES) {
    const b = makeDesignButton('seg', n, `${n}×${n}`, () => setOption('mapSize', n));
    mapOptionsEl.appendChild(b);
    designRefs.map[n] = b;
  }

  for (const [key, t] of Object.entries(THEMES)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'theme-swatch';
    b.dataset.value = key;
    b.setAttribute('aria-label', 'Background ' + t.name);
    b.title = t.name;
    b.style.setProperty('--th-sky', `linear-gradient(180deg, ${hexCss(t.zenith)}, ${hexCss(t.mid)} 55%, ${hexCss(t.horizon)})`);
    b.style.setProperty('--th-ground', hexCss(t.grass === 0xffffff ? 0x79b956 : t.grass));
    b.innerHTML = `<span class="theme-fill"></span><span class="theme-name">${t.name}</span>`;
    b.addEventListener('click', () => setOption('theme', key));
    themeOptionsEl.appendChild(b);
    designRefs.theme[key] = b;
  }

  const checkerBtn = makeDesignButton('chip', 'checker', 'CHECKER', () => setFloorMode('checker'));
  floorOptionsEl.appendChild(checkerBtn);
  designRefs.floor.checker = checkerBtn;

  const customBtn = makeDesignButton('chip chip-image', 'custom', 'MY IMAGE', () => setFloorMode('custom'));
  customBtn.hidden = !state.floorSrc;
  floorOptionsEl.appendChild(customBtn);
  designRefs.floor.custom = customBtn;

  if (hapticOptionsEl) {
    for (const [key, label] of [['on', 'ON'], ['off', 'OFF']]) {
      const b = makeDesignButton('seg', key, label, () => setHaptics(key === 'on'));
      hapticOptionsEl.appendChild(b);
      designRefs.haptic[key] = b;
    }
  }
}

function updateDesignUI() {
  const o = state.options;
  for (const [key, b] of Object.entries(designRefs.snake)) b.classList.toggle('active', key === o.snake);
  for (const [key, b] of Object.entries(designRefs.fruit)) b.classList.toggle('active', key === o.fruit);
  for (const [key, b] of Object.entries(designRefs.count)) b.classList.toggle('active', Number(key) === o.fruitCount);
  for (const [key, b] of Object.entries(designRefs.map)) b.classList.toggle('active', Number(key) === o.mapSize);
  for (const [key, b] of Object.entries(designRefs.theme)) b.classList.toggle('active', key === o.theme);
  for (const [key, b] of Object.entries(designRefs.haptic)) {
    b.classList.toggle('active', (key === 'on') === Boolean(state.settings.haptics));
  }

  const hasCustomFloor = Boolean(state.floorSrc);
  for (const [key, b] of Object.entries(designRefs.floor)) {
    const usable = key !== 'custom' || hasCustomFloor;
    b.classList.toggle('active', usable && key === o.floor);
  }
  if (designRefs.floor.custom) {
    designRefs.floor.custom.hidden = !hasCustomFloor;
    if (hasCustomFloor && state.floorThumb) {
      designRefs.floor.custom.style.setProperty('--chip', `url("${state.floorThumb}") center/cover`);
    }
  }
  if (floorRemoveBtn) floorRemoveBtn.hidden = !hasCustomFloor;

  snakeColorName.textContent = SNAKE_PALETTES[o.snake].name;
  fruitName.textContent = o.fruit === 'mixed' ? 'MIXED' : FRUIT_INFO[o.fruit].name;
  countName.textContent = String(o.fruitCount);
  if (mapName) mapName.textContent = `${o.mapSize} × ${o.mapSize}`;
  themeName.textContent = THEMES[o.theme].name;
  if (floorNameEl) {
    floorNameEl.textContent = o.floor === 'custom' && hasCustomFloor
      ? shortFloorName(state.floorName)
      : 'CHECKER';
  }
  updateNameUI();
  updateStatsUI();
}

function updateNameUI() {
  if (!nameInput) return;
  const active = document.activeElement === nameInput;
  if (!active && nameInput.value !== state.settings.name) nameInput.value = state.settings.name;
  if (nameCount) {
    const shown = active ? nameInput.value : state.settings.name;
    nameCount.textContent = `${shown.length}/${NAME_MAX}`;
  }
}

/* ── lifetime stats + achievements ──────────────────────── */
function ensureAchievementUI() {
  if (!achievementGrid || achievementGrid.childElementCount) return;
  const frag = document.createDocumentFragment();
  for (const a of ACHIEVEMENTS) {
    const el = document.createElement('div');
    el.className = 'achievement';
    el.dataset.id = a.id;
    el.title = `${a.name} — ${a.desc}`;
    const icon = document.createElement('span');
    icon.className = 'ach-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = a.icon;
    const text = document.createElement('span');
    text.className = 'ach-text';
    const name = document.createElement('span');
    name.className = 'ach-name';
    name.textContent = a.name;
    const desc = document.createElement('span');
    desc.className = 'ach-desc';
    desc.textContent = a.desc;
    text.append(name, desc);
    el.append(icon, text);
    frag.appendChild(el);
  }
  achievementGrid.appendChild(frag);
}

function updateStatsUI() {
  ensureAchievementUI();
  const s = state.stats;
  const runActive =
    state.mode === 'countdown' || state.mode === 'playing' ||
    state.mode === 'paused' || state.mode === 'dying';
  const bestScore = Math.max(s.bestScore, state.best);
  const bestLength = Math.max(s.bestLength, runActive ? state.maxLen : 0);
  const bestCombo = Math.max(s.bestCombo, runActive ? state.bestCombo : 1);
  if (statBestScore) statBestScore.textContent = bestScore.toLocaleString('en-US');
  if (statBestLength) statBestLength.textContent = String(bestLength);
  if (statBestCombo) statBestCombo.textContent = 'x' + bestCombo;
  if (statRuns) statRuns.textContent = String(s.runs);
  if (statTotalFruit) statTotalFruit.textContent = String(s.totalFruit);
  if (statStreak) statStreak.textContent = String(s.bestStreak);
  const unlocked = new Set(s.achievements);
  if (achievementGrid) {
    for (const el of achievementGrid.children) {
      const on = unlocked.has(el.dataset.id);
      el.classList.toggle('unlocked', on);
      el.classList.toggle('locked', !on);
      el.setAttribute('aria-label', `${el.title} — ${on ? 'unlocked' : 'locked'}`);
    }
  }
  if (achievementCount) {
    achievementCount.textContent = `${s.achievements.length} / ${ACHIEVEMENTS.length}`;
  }
}

function checkAchievements(live = false) {
  const s = state.stats;
  const have = new Set(s.achievements);
  const runLen = Math.max(state.maxLen, state.snake.length);
  const lifetimeFruit = s.totalFruit + (live ? state.eaten : 0);
  const tests = {
    first_bite: state.eaten >= 1,
    fruit_20: state.eaten >= 20,
    combo_5: Math.max(state.bestCombo, state.combo) >= 5,
    length_50: runLen >= 50,
    board_45: GRID === 45 && runLen >= 10,
    score_500: state.score >= 500,
    fruit_100: lifetimeFruit >= 100,
    runs_10: s.runs >= 10,
  };
  const fresh = ACHIEVEMENTS.filter((a) => !have.has(a.id) && tests[a.id]);
  if (!fresh.length) return fresh;
  for (const a of fresh) s.achievements.push(a.id);
  saveStats();
  updateStatsUI();
  audio.achievement();
  haptic([18, 30, 18]);
  if (fresh.length === 1) toast(`★ ${fresh[0].name} UNLOCKED`);
  else toast(`★ ${fresh.length} ACHIEVEMENTS UNLOCKED`);
  return fresh;
}

function recordRunStats(record) {
  const s = state.stats;
  s.runs += 1;
  s.totalFruit += state.eaten;
  s.bestLength = Math.max(s.bestLength, state.maxLen, state.snake.length);
  s.bestCombo = Math.max(s.bestCombo, state.bestCombo);
  s.bestScore = Math.max(s.bestScore, state.best);
  s.bestRunFruit = Math.max(s.bestRunFruit, state.eaten);
  if (record) {
    s.recordStreak += 1;
    s.bestStreak = Math.max(s.bestStreak, s.recordStreak);
  } else {
    s.recordStreak = 0;
  }
  saveStats();
  updateStatsUI();
  checkAchievements(false);
}

function applyOptions() {
  applySnakePalette(state.options.snake);
  applyTheme(state.options.theme);
  syncFruitCount();
  // Re-resolve shared fruit skins against the new local skin choice.
  if (fruitSyncActive()) state.appliedWorldRev = -1;
}

function onlineLobby() {
  return !state.daily.active && net.status === 'online' && net.hasWorld;
}

function setOption(key, value) {
  if (key === 'fruitCount' || key === 'mapSize') value = Number(value);
  if (state.options[key] === value) return;

  // The daily challenge runs fixed rules so every player gets the same board.
  if (state.daily.active && (key === 'mapSize' || key === 'fruitCount' || key === 'fruit')) {
    updateDesignUI();
    toast('DAILY RULES LOCKED FOR THIS RUN');
    return;
  }

  // Map size and fruit count are lobby-wide while connected, so ask the
  // relay and let its broadcast update every client (including this one).
  if (onlineLobby() && (key === 'mapSize' || key === 'fruitCount')) {
    net.setLobby({ [key]: value });
    audio.click();
    return;
  }

  state.options[key] = value;
  saveOptions();
  if (key === 'mapSize') {
    applyMapSize(value);
    updateDesignUI();
  } else {
    applyOptions();
    updateDesignUI();
  }
  audio.click();
}

function openDesign(from = 'start') {
  state.designReturn = from;
  ensureDesignUI();
  updateDesignUI();
  audio.init();
  audio.click();
  showScreen('design');
}

function closeDesign() {
  audio.click();
  if (state.designReturn === 'pause' && state.mode === 'paused') {
    showScreen('pause');
  } else {
    showScreen('start');
    startBest.textContent = padScore(state.best);
  }
}


function updateNetworkHUD() {
  if (!netStat) return;
  const status = net.status;
  const count = net.count();
  const daily = state.daily.active;
  const key = status + ':' + count + ':' + (daily ? 'daily' : 'normal');
  if (updateNetworkHUD._key === key) return;
  updateNetworkHUD._key = key;

  let hud = 'SOLO';
  let start = daily ? 'DAILY RUN' : 'SOLO RUN';
  if (!daily) {
    if (status === 'connecting') {
      hud = '…';
      start = 'WAKING SERVER…';
    } else if (status === 'online') {
      hud = count > 1 ? `${count} LIVE` : 'ONLINE';
      start = count > 1 ? `${count} SNAKES LIVE` : 'ONLINE · INVITE A FRIEND';
    } else if (status === 'offline') {
      hud = 'RETRY';
      start = 'SERVER OFFLINE — SOLO';
    } else if (status === 'full') {
      hud = 'FULL';
      start = 'GARDEN FULL — SOLO';
    }
  }

  netStat.dataset.state = status;
  netStat.title = net.serverUrl
    ? `Multiplayer: ${status} · ${net.serverUrl}`
    : 'Multiplayer server not configured';
  setText(netCount, hud);
  setText(startNet, start);
}

/* ── live lobby ladder ──────────────────────────────────── */
const LADDER_LIMIT = 5;
const LADDER_INTERVAL_MS = 250;
let ladderSignature = '';
let ladderRoster = new Map();
let ladderRosterReady = false;
let ladderLeaderId = null;
let lastLadderAt = -Infinity;

const displayPlayerName = (name) => String(name || '').trim().toUpperCase() || 'SNAKE';

function resetLadderTracking() {
  ladderRoster.clear();
  ladderRosterReady = false;
  ladderLeaderId = null;
}

function updateLadder(force = false) {
  if (!ladderWrap || !ladderList) return;
  const now = performance.now();
  if (!force && now - lastLadderAt < LADDER_INTERVAL_MS) return;
  lastLadderAt = now;

  if (state.daily.active) {
    resetLadderTracking();
    if (!ladderWrap.hidden) ladderWrap.hidden = true;
    if (ladderSignature !== '') {
      ladderSignature = '';
      ladderList.replaceChildren();
    }
    return;
  }

  if (!onlineLobby()) {
    resetLadderTracking();
    if (!ladderWrap.hidden) ladderWrap.hidden = true;
    if (ladderSignature !== '') {
      ladderSignature = '';
      ladderList.replaceChildren();
    }
    return;
  }

  const activeRun =
    state.mode === 'countdown' || state.mode === 'playing' ||
    state.mode === 'paused' || state.mode === 'dying';
  const rows = [];

  for (const remote of remoteSnapshot) {
    const len = remote.snake ? remote.snake.length : 0;
    if (!len) continue;
    rows.push({
      id: remote.id,
      name: sanitizePlayerName(remote.name) || 'SNAKE',
      len,
      score: Number(remote.score) || 0,
      palette: remote.palette,
      me: false,
    });
  }
  if (activeRun && state.snake.length) {
    rows.push({
      id: net.selfId || '__self__',
      name: state.settings.name || 'SNAKE',
      len: state.snake.length,
      score: state.score,
      palette: state.options.snake,
      me: true,
    });
  }

  rows.sort((a, b) =>
    (b.len - a.len) ||
    (b.score - a.score) ||
    String(a.id).localeCompare(String(b.id))
  );

  if (activeRun) {
    const seen = new Set();
    for (const row of rows) {
      if (row.me) continue;
      seen.add(row.id);
      const known = ladderRoster.has(row.id);
      if (!known && ladderRosterReady) toast(`${displayPlayerName(row.name)} JOINED`);
      ladderRoster.set(row.id, row.name);
    }
    for (const [id, name] of [...ladderRoster]) {
      if (seen.has(id)) continue;
      ladderRoster.delete(id);
      if (ladderRosterReady) toast(`${displayPlayerName(name)} LEFT`);
    }
    ladderRosterReady = true;

    if (rows.length >= 2) {
      const leader = rows[0];
      if (ladderLeaderId === null) {
        ladderLeaderId = leader.id;
      } else if (ladderLeaderId !== leader.id) {
        ladderLeaderId = leader.id;
        toast(leader.me ? '★ YOU TAKE THE LEAD' : `★ ${displayPlayerName(leader.name)} TAKES THE LEAD`);
      }
    } else {
      ladderLeaderId = null;
    }
  } else {
    resetLadderTracking();
  }

  const top = rows.slice(0, LADDER_LIMIT);
  ladderWrap.hidden = top.length === 0;
  const signature = top
    .map((r) => [r.id, r.name, r.len, r.score, r.palette, r.me ? 1 : 0].join('\u0001'))
    .join('\u0002');
  if (signature === ladderSignature) return;
  ladderSignature = signature;

  const frag = document.createDocumentFragment();
  top.forEach((row, index) => {
    const li = document.createElement('li');
    li.className = 'ladder-row' + (row.me ? ' me' : '');

    const rank = document.createElement('span');
    rank.className = 'ladder-rank';
    rank.textContent = String(index + 1);

    const dot = document.createElement('span');
    dot.className = 'ladder-dot';
    const pal = SNAKE_PALETTES[row.palette] || SNAKE_PALETTES.classic;
    dot.style.background = hexCss(pal.colors[0]);

    const name = document.createElement('span');
    name.className = 'ladder-name';
    name.textContent = row.name;

    const len = document.createElement('span');
    len.className = 'ladder-len';
    len.textContent = String(row.len);

    li.append(rank, dot, name, len);
    frag.appendChild(li);
  });
  ladderList.replaceChildren(frag);
}

function updateHUD() {
  updateNetworkHUD();
  setText(scoreEl, padScore(state.score), 'score');
  setText(bestEl, padScore(state.best), 'best');
  setText(lengthEl, String(state.snake.length).padStart(4, '0'), 'length');

  const mult = (BASE_STEP / state.stepDuration) * (state.boosting ? BOOST_MULT : 1);
  setText(speedEl, mult.toFixed(2) + 'x', 'speed');
  speedFill.style.transform = `scaleX(${clamp((mult - 1) / 1.35, 0.04, 1)})`;

  const bp = Math.round(state.boostMeter * 100);
  setText(boostEl, state.boosting ? 'SPRINTING' : bp <= 1 ? 'EMPTY' : bp + '%', 'boost');
  boostFill.style.transform = `scaleX(${clamp(state.boostMeter, 0, 1)})`;

  const comboOn = state.combo > 1 && state.comboTimer > 0;
  comboBadge.classList.toggle('show', comboOn);
  if (comboOn) {
    setText(comboNum, 'x' + state.combo, 'combo');
    comboFill.style.transform = `scaleX(${clamp(state.comboTimer / COMBO_WINDOW, 0, 1)})`;
    comboBadge.style.transform = `translateY(0) scale(${(1 + state.comboPulse * 0.08).toFixed(3)})`;
  } else {
    comboBadge.style.transform = '';
  }

  // Edge warning when the head is a step or two from the fence.
  let danger = 0;
  const head = state.snake[0];
  if (head && (state.mode === 'playing' || state.mode === 'countdown')) {
    const edge = Math.min(head.x, head.z, GRID - 1 - head.x, GRID - 1 - head.z);
    if (edge <= 0) danger = 1;
    else if (edge === 1) danger = 0.5;
  }
  if (danger !== state.dangerLevel) {
    state.dangerLevel = danger;
    document.documentElement.style.setProperty('--danger', String(danger));
  }

  document.body.classList.toggle('playing', state.mode === 'playing');
  document.body.classList.toggle('boosting', state.mode === 'playing' && state.boosting);
  document.body.classList.toggle('fpv', state.cameraMode === 'fpv');
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toastEl.classList.remove('show'), 1400);
}

function flash(color, strength = 0.35) {
  flashEl.style.background = `radial-gradient(circle at 50% 46%, ${color} 0%, transparent 68%)`;
  if (flashEl._anim) flashEl._anim.cancel();
  flashEl._anim = flashEl.animate(
    [{ opacity: strength }, { opacity: 0 }],
    { duration: 480, easing: 'ease-out' }
  );
}

function scorePopup(points, combo) {
  const el = document.createElement('div');
  el.className = 'score-pop';
  el.innerHTML = `<b>+${points}</b>${combo > 1 ? `<span>x${combo}</span>` : ''}`;
  el.style.left = 50 + (Math.random() * 14 - 7) + '%';
  el.style.top = 38 + (Math.random() * 8 - 4) + '%';
  popupsEl.appendChild(el);
  el.animate(
    [
      { opacity: 0, transform: 'translate(-50%, 10px) scale(0.85)' },
      { opacity: 1, transform: 'translate(-50%, 0) scale(1)', offset: 0.16 },
      { opacity: 1, transform: 'translate(-50%, -26px) scale(1)', offset: 0.66 },
      { opacity: 0, transform: 'translate(-50%, -52px) scale(0.95)' },
    ],
    { duration: 1050, easing: 'cubic-bezier(0.16, 0.8, 0.3, 1)' }
  ).onfinish = () => el.remove();
}

function setCountdownText(text) {
  countdownNum.textContent = text;
  countdownNum.classList.remove('tick');
  void countdownNum.offsetWidth;
  countdownNum.classList.add('tick');
}

/* ═══════════════════════════════════════════════════════════════
   FLOW
   ═══════════════════════════════════════════════════════════════ */
// Adopt the relay's lobby settings and drop any solo-only resize, so a
// deferred local map change can never override the shared board.
function syncLobbySettings() {
  if (!onlineLobby() || !net.lobby.seen) return false;
  const lobby = net.lobby;
  let changed = false;
  if (state.options.mapSize !== lobby.mapSize) {
    state.options.mapSize = lobby.mapSize;
    changed = true;
  }
  if (state.options.fruitCount !== lobby.fruitCount) {
    state.options.fruitCount = lobby.fruitCount;
    changed = true;
  }
  state.pendingMapSize = null;
  if (changed) {
    saveOptions();
    updateDesignUI();
  }
  if (lobby.mapSize !== GRID) setGridSize(lobby.mapSize);
  return true;
}

function startGame(fromDaily = false) {
  if (state.daily.active && !fromDaily) {
    toast(state.mode === 'gameover'
      ? 'DAILY ATTEMPT USED — BACK TOMORROW'
      : 'DAILY RUN IN PROGRESS — ONE ATTEMPT');
    return;
  }
  audio.init();
  audio.click();
  if (state.countdownHideTimer) {
    clearTimeout(state.countdownHideTimer);
    state.countdownHideTimer = null;
  }
  resetRunResultUI();
  if (state.daily.active) {
    // Daily runs are solo and always use the fixed rules; never let a lobby
    // broadcast or a pending resize leak in.
    state.pendingMapSize = null;
    state.daily.rng = makeRng(hashSeed(DAILY_SALT + state.daily.date));
  } else if (!syncLobbySettings()) {
    if (state.pendingMapSize && state.pendingMapSize !== GRID) {
      setGridSize(state.pendingMapSize);
    }
    state.pendingMapSize = null;
  }
  resetGame();
  state.mode = 'countdown';
  state.countdown = 3.0;
  state.lastCount = 3;
  state.visualT = 0;
  state.cameraMode = 'fpv';
  updateCamLabel();
  showScreen(null);
  countdownEl.classList.add('active');
  setCountdownText('3');
  audio.beep(false);
  updateLadder(true);
  updateNetworkHUD();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function resetRunResultUI() {
  if (restartBtn) {
    restartBtn.disabled = false;
    restartBtn.textContent = 'PLAY AGAIN';
  }
  if (overFoot) overFoot.innerHTML = 'PRESS <kbd>ENTER</kbd> TO PLAY AGAIN';
  if (overDaily) {
    overDaily.hidden = true;
    overDaily.textContent = '';
  }
}

function updateDailyUI() {
  if (!dailyBtn) return;
  const today = localDateKey();
  const yesterday = previousDateKey(today);
  const d = loadDaily();
  const playedToday = d.played && d.date === today;
  const finishedToday = playedToday && d.finished;
  // A streak stays live while the last finish was today or yesterday.
  const streak = d.lastFinishDate === today || d.lastFinishDate === yesterday ? d.streak : 0;

  let title = 'DAILY CHALLENGE';
  let info = `${formatDailyDate(today)} · SAME SEED · 25×25 · 3 FRUIT`;
  if (finishedToday) {
    title = 'DAILY DONE';
    info = `${d.score.toLocaleString('en-US')} PTS · ${d.fruit} FRUIT · BEST ${d.bestScore.toLocaleString('en-US')}`;
  } else if (playedToday) {
    title = 'ATTEMPT USED';
    info = 'COME BACK TOMORROW FOR A NEW SEED';
  }

  if (dailyTitle) dailyTitle.textContent = title;
  if (dailyInfo) dailyInfo.textContent = info;
  dailyBtn.classList.toggle('done', playedToday);
  if (dailyStreak) {
    dailyStreak.hidden = streak < 1;
    dailyStreak.textContent = streak >= 1 ? `STREAK ${streak}` : '';
  }
  const streakBit = streak >= 1 ? ` · ${streak} day streak` : '';
  dailyBtn.setAttribute(
    'aria-label',
    `${title} — ${info}${streakBit}. One attempt per day on a 25 by 25 board with 3 fruit and the same seed for everyone.`
  );
}

function startDaily() {
  const today = localDateKey();
  const d = loadDaily();
  if (d.played && d.date === today) {
    audio.click();
    toast(d.finished ? 'DAILY DONE — BACK TOMORROW' : 'DAILY ATTEMPT USED — BACK TOMORROW');
    return;
  }
  if (state.mode !== 'menu') return;
  audio.init();
  audio.click();
  net.leave();

  // Remember the saved layout so the daily rules never overwrite it.
  state.daily.prevOptions = { ...state.options };
  state.daily.prevPendingMap = state.pendingMapSize;
  state.daily.active = true;
  state.daily.date = today;
  state.options.mapSize = DAILY_RULES.mapSize;
  state.options.fruitCount = DAILY_RULES.fruitCount;
  state.options.fruit = DAILY_RULES.fruit;
  state.pendingMapSize = null;

  // Mark the one attempt as used before the first step.
  d.date = today;
  d.played = true;
  d.finished = false;
  d.score = 0;
  d.fruit = 0;
  d.length = START_LEN;
  d.combo = 1;
  saveDaily(d);

  if (GRID !== DAILY_RULES.mapSize) setGridSize(DAILY_RULES.mapSize);
  updateDesignUI();
  resetRunResultUI();
  startGame(true);
  updateDailyUI();
  toast(`DAILY ${formatDailyDate(today)} · ONE ATTEMPT`);
}

function toMenu() {
  net.leave();
  const wasDaily = state.daily.active;
  if (wasDaily) {
    // Restore the player's own layout after a daily run (finished or abandoned).
    if (state.daily.prevOptions) state.options = { ...state.daily.prevOptions };
    const prevPending = state.daily.prevPendingMap;
    state.daily.active = false;
    state.daily.date = '';
    state.daily.prevOptions = null;
    state.daily.prevPendingMap = null;
    state.daily.rng = Math.random;
    state.mode = 'menu';
    if (state.options.mapSize !== GRID) setGridSize(state.options.mapSize);
    state.pendingMapSize = prevPending && prevPending !== GRID ? prevPending : null;
    applyOptions();
    updateDesignUI();
    updateDailyUI();
  } else if (!syncLobbySettings()) {
    if (state.pendingMapSize && state.pendingMapSize !== GRID) {
      setGridSize(state.pendingMapSize);
    }
    state.pendingMapSize = null;
  }
  resetGame();
  state.mode = 'menu';
  state.menuAngle = 0.6;
  countdownEl.classList.remove('active');
  resetRunResultUI();
  showScreen('start');
  startBest.textContent = padScore(state.best);
  updateHUD();
  updateLadder(true);
  updateDailyUI();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function togglePause() {
  if (state.mode === 'playing') {
    state.mode = 'paused';
    state.boostHeld = false;
    state.boosting = false;
    showScreen('pause');
    audio.click();
  } else if (state.mode === 'paused') {
    state.mode = 'playing';
    showScreen(null);
    audio.click();
  }
}

function toggleCamera() {
  state.cameraMode = state.cameraMode === 'fpv' ? 'chase' : 'fpv';
  updateCamLabel();
  toast(state.cameraMode === 'chase' ? 'FOLLOW CAMERA' : 'FIRST-PERSON VIEW');
  audio.click();
}

/* ── sound settings ─────────────────────────────────────── */
function updateAudioUI() {
  const muted = state.settings.muted || state.settings.volume === 0;
  const percent = Math.round(state.settings.volume * 100);

  if (soundBtn) {
    soundBtn.classList.toggle('muted', muted);
    soundBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    soundBtn.title = muted ? 'Sound off (M)' : `Sound ${percent}% (M)`;
    const label = soundBtn.querySelector('.sound-label');
    if (label) label.textContent = muted ? 'MUTED' : 'SOUND';
  }
  if (pauseSoundVal) pauseSoundVal.textContent = muted ? 'OFF' : percent + '%';
  if (pauseSoundBtn) pauseSoundBtn.textContent = state.settings.muted ? 'UNMUTE' : 'MUTE';
  // Never fight the user while they drag the slider.
  if (volumeRange && document.activeElement !== volumeRange) {
    volumeRange.value = String(percent);
  }
}

function applyAudioSettings() {
  audio.setMuted(state.settings.muted);
  audio.setVolume(state.settings.volume);
  updateAudioUI();
}

function toggleMute() {
  state.settings.muted = !state.settings.muted;
  if (!state.settings.muted && state.settings.volume === 0) state.settings.volume = 0.5;
  saveSettings();
  audio.init();
  applyAudioSettings();
  toast(state.settings.muted ? 'SOUND OFF' : 'SOUND ON');
}

function setVolume(volume) {
  state.settings.volume = clamp(Number(volume) || 0, 0, 1);
  if (state.settings.volume > 0 && state.settings.muted) state.settings.muted = false;
  saveSettings();
  audio.init();
  applyAudioSettings();
}

/* ── haptics (mobile vibration) ────────────────────────── */
function haptic(pattern) {
  if (!state.settings.haptics) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try { navigator.vibrate(pattern); } catch (e) { /* ignore */ }
}

function setHaptics(on) {
  state.settings.haptics = Boolean(on);
  saveSettings();
  updateDesignUI();
  audio.click();
  if (state.settings.haptics) haptic(12);
}

/* ── share the run ──────────────────────────────────────── */
function runShareText() {
  const lines = [
    `SNAKE 3D — ${state.score.toLocaleString('en-US')} pts`,
    `${state.snake.length} long · ${state.eaten} fruit · best chain x${state.bestCombo}`,
  ];
  if (state.lastRecord) lines.push('NEW PERSONAL BEST');
  lines.push(location.origin + location.pathname);
  return lines.join('\n');
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* fall through to the legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

function setShareStatus(message, kind = '') {
  if (!shareStatus) return;
  shareStatus.textContent = message;
  shareStatus.classList.toggle('ok', kind === 'ok');
  shareStatus.classList.toggle('error', kind === 'error');
}

async function shareRun() {
  const text = runShareText();
  audio.click();

  // Native share sheets only make sense on touch devices; on desktop the
  // Windows share dialog would swallow the click, so copy instead.
  if (isCoarse && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'SNAKE 3D', text });
      setShareStatus('SHARED!', 'ok');
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      // Fall through to the clipboard.
    }
  }

  const copied = await copyToClipboard(text);
  setShareStatus(copied ? 'COPIED TO CLIPBOARD' : 'COULD NOT COPY', copied ? 'ok' : 'error');
  if (copied) toast('RESULT COPIED');
}

/* ── invite links & private rooms ───────────────────────── */
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // avoids 0/O and 1/I
const ROOM_CODE_LENGTH = 5;

function makeRoomCode() {
  let out = '';
  try {
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(ROOM_CODE_LENGTH);
      window.crypto.getRandomValues(buf);
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        out += ROOM_ALPHABET[buf[i] % ROOM_ALPHABET.length];
      }
    }
  } catch (e) {
    out = '';
  }
  if (out.length !== ROOM_CODE_LENGTH) {
    out = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      out += ROOM_ALPHABET[(Math.random() * ROOM_ALPHABET.length) | 0];
    }
  }
  return out;
}

function roomInviteUrl(code) {
  const url = new URL(window.location.href);
  if (code && code !== 'MAIN') url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  url.hash = '';
  return url.toString();
}

function applyRoomToUrl(code) {
  try {
    const url = new URL(window.location.href);
    const current = url.searchParams.get('room');
    if (code && code !== 'MAIN') {
      if (current !== code) {
        url.searchParams.set('room', code);
        window.history.replaceState(null, '', url.toString());
      }
    } else if (current !== null) {
      url.searchParams.delete('room');
      window.history.replaceState(null, '', url.toString());
    }
  } catch (e) { /* ignore */ }
}

function updateRoomUI() {
  if (!roomBar) return;
  const info = net.room;
  // The bar only makes sense with a relay that understands rooms; older
  // relays stay in the public lobby and keep the title card unchanged.
  const show = net.enabled && info.supported !== false;
  roomBar.hidden = !show;
  if (!show) return;
  const code = info.code || 'MAIN';
  const isPublic = code === 'MAIN';
  roomBar.dataset.room = code;
  if (roomCodeEl) roomCodeEl.textContent = isPublic ? 'PUBLIC' : code;
  if (inviteBtn) {
    inviteBtn.textContent = isPublic ? 'CREATE + INVITE' : 'INVITE LINK';
    inviteBtn.setAttribute('aria-label', isPublic
      ? 'Create a private room and copy its invite link'
      : `Copy the invite link for room ${code}`);
  }
  if (roomLeaveBtn) roomLeaveBtn.hidden = isPublic;
}

let suppressOnlineToast = false;
let suppressOnlineToastTimer = null;
function holdOnlineToast() {
  suppressOnlineToast = true;
  clearTimeout(suppressOnlineToastTimer);
  suppressOnlineToastTimer = setTimeout(() => { suppressOnlineToast = false; }, 8000);
}

async function inviteFriends() {
  if (!net.enabled) return;
  audio.init();
  audio.click();
  const info = net.room;
  if (info.supported === false) {
    toast('RELAY UPDATE NEEDED FOR INVITE LINKS');
    return;
  }
  const isPublic = !info.custom;
  // From the public lobby, invite first creates a private room so friends
  // land together without strangers; inside a room it just copies the link.
  const code = isPublic ? makeRoomCode() : info.code;
  if (isPublic) {
    holdOnlineToast();
    net.joinRoom(code);
  }
  updateRoomUI();
  const copied = await copyToClipboard(roomInviteUrl(code));
  if (copied) {
    toast(isPublic ? `PRIVATE ROOM ${code} · INVITE LINK COPIED` : `INVITE LINK COPIED · ROOM ${code}`);
  } else {
    toast(isPublic ? `PRIVATE ROOM ${code} · LINK IN ADDRESS BAR` : `ROOM ${code} · COULD NOT COPY LINK`);
  }
}

function leavePrivateRoom() {
  if (!net.enabled) return;
  audio.click();
  holdOnlineToast();
  net.joinRoom('');
  updateRoomUI();
  toast('PUBLIC LOBBY');
}

function die(reason) {
  if (state.mode !== 'playing') return;
  state.mode = 'dying';
  state.deathTimer = 0;
  state.deathReason = reason;
  state.prevSnake = state.snake.map((c) => ({ ...c }));
  state.visualT = 0;
  state.stepTimer = 0;
  state.boosting = false;
  state.boostHeld = false;
  state.shake = 0.45;
  state.fovKick = -13;
  state.headPop = 0;
  state.comboPulse = 0;

  const head = state.snake[0];
  const hp = cellToWorld(head);
  state.crashPos = new THREE.Vector3(hp.x, 0.4, hp.z);

  spawnParticles(hp.x, 0.55, hp.z, 90, [0xd9453d, 0x7ecf5c, 0xf7f0dc, 0xffd66b], 5.4);
  // Shatter a few body segments so the whole snake bursts, not just the head.
  const burst = Math.min(state.snake.length - 1, 13);
  for (let i = 1; i <= burst; i++) {
    const cell = state.snake[i];
    if (!cell) continue;
    const cp = cellToWorld(cell);
    const t = i / burst;
    spawnParticles(
      cp.x, 0.42, cp.z, 6,
      [0x5aa84b, 0x7ecf5c, 0x39702f],
      1.8 + (1 - t) * 2.2
    );
  }
  audio.death();
  haptic([70, 45, 130]);
  flash('rgba(217,69,61,0.6)', 0.4);
  comboBadge.classList.remove('show');
  state.menuAngle = 0.6;
}

function finishDeath() {
  state.mode = 'gameover';
  net.leave();
  const record = state.score > state.bestBefore && state.score > 0;
  if (state.score > state.best) {
    state.best = state.score;
    saveBest(state.best);
  }
  state.lastRecord = record;
  overScore.textContent = state.score.toLocaleString('en-US');
  overLength.textContent = String(state.snake.length);
  overFood.textContent = String(state.eaten);
  if (overCombo) overCombo.textContent = 'x' + state.bestCombo;
  overBest.textContent = state.best.toLocaleString('en-US');
  overReason.textContent = state.deathReason;
  recordBadge.classList.toggle('show', record);
  recordRunStats(record);
  if (record) haptic([22, 36, 22, 36, 80]);
  setShareStatus('');
  if (shareBtn) shareBtn.textContent = isCoarse && typeof navigator.share === 'function' ? 'SHARE RESULT' : 'COPY RESULT';
  if (state.daily.active) {
    const today = localDateKey();
    const d = loadDaily();
    const prev = d.lastFinishDate;
    let streak = 1;
    if (prev === previousDateKey(today)) streak = (Number(d.streak) || 0) + 1;
    else if (prev === today) streak = Math.max(1, Number(d.streak) || 0);
    d.date = today;
    d.played = true;
    d.finished = true;
    d.score = state.score;
    d.fruit = state.eaten;
    d.length = state.snake.length;
    d.combo = state.bestCombo;
    d.streak = streak;
    d.bestStreak = Math.max(Number(d.bestStreak) || 0, streak);
    d.bestScore = Math.max(Number(d.bestScore) || 0, state.score);
    d.lastFinishDate = today;
    saveDaily(d);
    if (overDaily) {
      overDaily.textContent = `DAILY ${formatDailyDate(today)} · ${state.score.toLocaleString('en-US')} PTS · STREAK ${streak} DAY${streak === 1 ? '' : 'S'}`;
      overDaily.hidden = false;
    }
    if (restartBtn) {
      restartBtn.disabled = true;
      restartBtn.textContent = 'DAILY DONE';
    }
    if (overFoot) overFoot.textContent = 'COME BACK TOMORROW FOR A NEW SEED';
    updateDailyUI();
  } else {
    resetRunResultUI();
  }
  startBest.textContent = padScore(state.best);
  updateHUD();
  updateLadder(true);
  showScreen('over');
}

/* ═══════════════════════════════════════════════════════════════
   GAMEPLAY
   ═══════════════════════════════════════════════════════════════ */
const dirYaw = (dir) => Math.atan2(-dir.x, -dir.z);

function steer(side) {
  if (state.mode !== 'playing') return;
  if (state.turnQueue.length >= 2) return;
  state.turnQueue.push(side);
  audio.turn();
}

function tick() {
  if (state.mode !== 'playing') return;

  if (state.turnQueue.length) {
    const turn = state.turnQueue.shift();
    const d = state.dir;
    state.dir = turn > 0 ? { x: -d.z, z: d.x } : { x: d.z, z: -d.x };
  }

  const head = state.snake[0];
  const nx = head.x + state.dir.x;
  const nz = head.z + state.dir.z;

  if (nx < 0 || nx >= GRID || nz < 0 || nz >= GRID) {
    state.crashPos = new THREE.Vector3(
      (clamp(nx, 0, GRID - 1) - HALF) * CELL,
      0.35,
      (clamp(nz, 0, GRID - 1) - HALF) * CELL
    );
    die('You hit the garden fence!');
    return;
  }

  const willGrow = state.pendingGrowth > 0;
  const collisionLimit = willGrow ? state.snake.length : state.snake.length - 1;
  for (let i = 0; i < collisionLimit; i++) {
    const s = state.snake[i];
    if (s.x === nx && s.z === nz) {
      die('You bit your own tail!');
      return;
    }
  }

  const foodIndex = state.foods.findIndex((f) => f.x === nx && f.z === nz);
  const ate = foodIndex >= 0;
  const eatenFruit = ate ? state.foods[foodIndex] : null;
  const old = state.snake;
  const next = [{ x: nx, z: nz }, ...old];
  if (willGrow) state.pendingGrowth--;
  else next.pop();

  state.prevSnake = next.map((_, i) => old[Math.min(i, old.length - 1)]);
  state.snake = next;

  if (ate) {
    const foodPos = cellToWorld(eatenFruit);
    const spark = (FRUIT_INFO[eatenFruit.kind] || FRUIT_INFO.apple).spark;
    state.foods.splice(foodIndex, 1);
    state.eaten++;
    state.pendingGrowth += FOOD_GROWTH;
    state.maxLen = Math.max(state.maxLen, state.snake.length);

    if (state.comboTimer > 0) state.combo = Math.min(9, state.combo + 1);
    else state.combo = 1;
    state.comboTimer = COMBO_WINDOW;
    state.bestCombo = Math.max(state.bestCombo, state.combo);

    const points = 10 * state.combo;
    state.score += points;
    if (state.score > state.best) {
      state.best = state.score;
      saveBest(state.best);
    }

    state.stepDuration = Math.max(MIN_STEP, BASE_STEP - state.eaten * 0.0015);
    state.stepTimer = Math.min(state.stepTimer, state.stepDuration);
    state.shake = Math.max(state.shake, 0.05 + state.combo * 0.012);
    // A little camera punch and head squash so every bite lands.
    state.fovKick = Math.min(11, state.fovKick + 1.8 + state.combo * 0.45);
    state.headPop = 1;
    state.comboPulse = 1;

    const px = foodPos.x + state.dir.x * 1.05;
    const pz = foodPos.z + state.dir.z * 1.05;
    spawnParticles(px, 0.58, pz, 44 + state.combo * 8, spark, 2.4 + state.combo * 0.14);
    const spark3 = state.combo >= 7
      ? ['rgba(255,255,255,0.8)', 0.36]
      : state.combo >= 5
        ? ['rgba(255,214,107,0.72)', 0.32]
        : state.combo >= 3
          ? ['rgba(224,138,60,0.66)', 0.27]
          : ['rgba(255,220,150,0.55)', 0.2];
    flash(spark3[0], spark3[1]);
    audio.eat(state.combo);
    haptic(state.combo >= 5 ? [10, 22, 14] : 12);
    scorePopup(points, state.combo);

    if (fruitSyncActive() && Number.isFinite(eatenFruit.id)) {
      // Tell the relay this fruit is gone so nobody else can eat it. The
      // local board hides it until the next snapshot confirms.
      state.eatenLocally.set(eatenFruit.id, performance.now());
      net.eat(eatenFruit.id);
    } else {
      spawnFruit(false);
    }
  }

  state.maxLen = Math.max(state.maxLen, state.snake.length);
  checkAchievements(true);
}

/* ═══════════════════════════════════════════════════════════════
   CAMERA
   ═══════════════════════════════════════════════════════════════ */
const desiredPos = new THREE.Vector3();
const desiredQuat = new THREE.Quaternion();
const lookTarget = new THREE.Vector3();
const headWorld = new THREE.Vector3();
const forwardV = new THREE.Vector3();
const lookMatrix = new THREE.Matrix4();
const scratchEuler = new THREE.Euler();

function getVisualT() {
  if (state.mode === 'playing') {
    return clamp(state.stepTimer / state.stepDuration, 0, 1);
  }
  return state.visualT;
}

function getSegmentPos(index, out) {
  const a = state.prevSnake[index] || state.snake[index] || state.snake[0];
  const b = state.snake[index] || a;
  const t = getVisualT();
  const gx = a.x + (b.x - a.x) * t;
  const gz = a.z + (b.z - a.z) * t;
  return out.set((gx - HALF) * CELL, 0, (gz - HALF) * CELL);
}

function updateCamera(dt) {
  getSegmentPos(0, headWorld);

  state.prevVisualYaw = state.visualYaw;
  const targetYaw = dirYaw(state.dir);
  state.visualYaw = dampAngle(state.visualYaw, targetYaw, 16, dt);

  let dyaw = state.visualYaw - state.prevVisualYaw;
  dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  const yawVel = dyaw / Math.max(dt, 0.0001);

  forwardV.set(-Math.sin(state.visualYaw), 0, -Math.cos(state.visualYaw));

  let kPos = 45;
  let kRot = 26;
  let targetFov = 74;
  let useLookAt = false;

  if (state.mode === 'menu') {
    state.menuAngle += dt * 0.045;
    const orbit = Math.max(19.5, HALF + 7);
    desiredPos.set(
      Math.cos(state.menuAngle) * orbit,
      Math.max(11.2, 11.2 + (GRID - 25) * 0.28) + Math.sin(state.menuAngle * 0.7) * 0.6,
      Math.sin(state.menuAngle) * orbit
    );
    lookTarget.set(0, 0.3, 0);
    targetFov = GRID > 30 ? 58 : 52;
    kPos = 2.5;
    kRot = 2.5;
    useLookAt = true;
  } else if (state.mode === 'gameover') {
    state.menuAngle += dt * 0.06;
    const c = state.crashPos;
    desiredPos.set(c.x + Math.cos(state.menuAngle) * 7.5, 6.0, c.z + Math.sin(state.menuAngle) * 7.5);
    lookTarget.copy(c);
    lookTarget.y = 0.25;
    targetFov = 55;
    kPos = 1.8;
    kRot = 2.0;
    useLookAt = true;
  } else if (state.mode === 'dying') {
    const c = state.crashPos;
    desiredPos.set(c.x - forwardV.x * 4.2, 6.2, c.z - forwardV.z * 4.2);
    lookTarget.copy(c);
    lookTarget.y = 0.3;
    targetFov = 56;
    kPos = 3.2;
    kRot = 3.4;
    useLookAt = true;
  } else if (state.cameraMode === 'chase') {
    desiredPos.copy(headWorld).addScaledVector(forwardV, -6.4);
    desiredPos.y = 4.0;
    lookTarget.copy(headWorld).addScaledVector(forwardV, 2.7);
    lookTarget.y = 0.3;
    targetFov = 58 + (state.boosting ? 4 : 0);
    kPos = 6;
    kRot = 9;
    useLookAt = true;
  } else {
    const moving = state.mode === 'playing';
    const bob = moving ? Math.sin(state.time * 13.5) * 0.01 * (state.boosting ? 1.7 : 1) : 0;
    const bobPitch = moving ? Math.sin(state.time * 13.5 + 0.8) * 0.004 : 0;

    desiredPos.copy(headWorld);
    desiredPos.y = 1.08 + bob;

    const rollTarget = clamp(-yawVel * 0.015, -0.03, 0.03);
    state.roll = damp(state.roll, moving || state.mode === 'countdown' ? rollTarget : 0, 9, dt);

    scratchEuler.set(-0.17 + bobPitch, state.visualYaw, state.roll, 'YXZ');
    desiredQuat.setFromEuler(scratchEuler);

    targetFov = 74 + (state.boosting ? 6 : 0);
    kPos = state.mode === 'countdown' ? 3.3 : 45;
    kRot = state.mode === 'countdown' ? 3.0 : 26;
  }

  if (state.shake > 0.0005) {
    desiredPos.x += (Math.random() - 0.5) * state.shake;
    desiredPos.y += (Math.random() - 0.5) * state.shake * 0.6;
    desiredPos.z += (Math.random() - 0.5) * state.shake;
  }

  // Eat/death punch layered on top of the mode's resting FOV.
  targetFov += state.fovKick;

  if (useLookAt) {
    lookMatrix.lookAt(desiredPos, lookTarget, UP);
    desiredQuat.setFromRotationMatrix(lookMatrix);
  }

  if (!state.cameraReady) {
    camera.position.copy(desiredPos);
    camera.quaternion.copy(desiredQuat);
    camera.fov = targetFov;
    state.cameraReady = true;
  } else {
    camera.position.lerp(desiredPos, 1 - Math.exp(-kPos * dt));
    camera.quaternion.slerp(desiredQuat, 1 - Math.exp(-kRot * dt));
  }

  camera.fov = damp(camera.fov, targetFov, 4.2, dt);
  camera.updateProjectionMatrix();
}

/* ═══════════════════════════════════════════════════════════════
   WORLD UPDATE
   ═══════════════════════════════════════════════════════════════ */
const dummy = new THREE.Object3D();

function updateSnakeVisuals() {
  const n = state.snake.length;
  const t = getVisualT();
  const time = state.time;

  for (let i = 0; i < n; i++) {
    const a = state.prevSnake[i] || state.snake[i];
    const b = state.snake[i];
    const gx = a.x + (b.x - a.x) * t;
    const gz = a.z + (b.z - a.z) * t;
    const x = (gx - HALF) * CELL;
    const z = (gz - HALF) * CELL;

    const bobY = 0.265 + Math.sin(time * 7 - i * 0.5) * 0.012;
    const pulse = 1 + 0.018 * Math.sin(time * 8 - i * 0.4);
    const pop = i === 0 ? 1 + state.headPop * 0.18 : 1;

    dummy.position.set(x, bobY, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(pulse * pop);
    dummy.updateMatrix();
    bodyMesh.setMatrixAt(i, dummy.matrix);
  }

  bodyMesh.count = n;
  bodyMesh.instanceMatrix.needsUpdate = true;

  getSegmentPos(0, headWorld);
  headGroup.visible =
    state.cameraMode === 'chase' ||
    state.mode === 'menu' ||
    state.mode === 'dying' ||
    state.mode === 'gameover';

  headGroup.position.set(headWorld.x, 0.3 + Math.sin(time * 7) * 0.012, headWorld.z);
  headGroup.rotation.y = state.visualYaw;
  headGroup.scale.setScalar(1 + state.headPop * 0.14);

  // blink
  const blinkPhase = time % 4.6;
  const blink = blinkPhase > 4.36 ? 0.12 : 1;
  for (const eye of eyeWhites) eye.scale.y = blink;
  for (const pupil of pupilMeshes) pupil.scale.y = blink;

  // tongue flick
  const flick = time % 2.8;
  const tongueOut = flick > 2.55 ? Math.sin((flick - 2.55) / 0.25 * Math.PI) : 0;
  tongue.scale.z = 0.25 + tongueOut * 1.3;
  tongue.position.z = -0.5 - tongueOut * 0.12;
}

function updateRemoteVisuals(dt) {
  if (state.daily.active) {
    // Daily runs are strictly solo: never draw lobby snakes over the board.
    remoteSnapshot = [];
    remoteBodyMesh.count = 0;
    remoteHeadMesh.count = 0;
    remoteYaw.clear();
    return;
  }
  remoteSnapshot = net.sample(performance.now());
  const time = state.time;
  let segCursor = 0;
  let headCursor = 0;
  const maxBody = MAX_REMOTE_PLAYERS * MAX_REMOTE_SEGMENTS;
  const seen = new Set();

  for (const remote of remoteSnapshot) {
    if (headCursor >= MAX_REMOTE_PLAYERS) break;
    if (!remote.snake.length) continue;
    seen.add(remote.id);

    const palette = SNAKE_PALETTES[remote.palette] || SNAKE_PALETTES.classic;
    remoteColorDeep.setHex(palette.colors[2]);

    const targetYaw = dirYaw(remote.dir);
    let yaw = remoteYaw.get(remote.id);
    if (yaw === undefined) yaw = targetYaw;
    yaw = dampAngle(yaw, targetYaw, 18, dt);
    remoteYaw.set(remote.id, yaw);

    const count = Math.min(remote.snake.length, MAX_REMOTE_SEGMENTS);
    for (let i = 0; i < count && segCursor < maxBody; i++) {
      const cell = remote.snake[i];
      const x = (cell.x - HALF) * CELL;
      const z = (cell.z - HALF) * CELL;
      const bobY = 0.265 + Math.sin(time * 7 - i * 0.5) * 0.012;
      const pulse = 1 + 0.018 * Math.sin(time * 8 - i * 0.4);

      remoteDummy.position.set(x, bobY, z);
      remoteDummy.rotation.set(0, 0, 0);
      remoteDummy.scale.setScalar(pulse);
      remoteDummy.updateMatrix();
      remoteBodyMesh.setMatrixAt(segCursor, remoteDummy.matrix);

      remoteColor.setHex(i % 2 === 0 ? palette.colors[0] : palette.colors[1]);
      remoteColor.lerp(remoteColorDeep, Math.min(1, i / 55) * 0.55);
      remoteBodyMesh.setColorAt(segCursor, remoteColor);
      segCursor++;
    }

    const head = remote.snake[0];
    const hx = (head.x - HALF) * CELL;
    const hz = (head.z - HALF) * CELL;
    const headY = 0.3 + Math.sin(time * 7) * 0.012;
    remoteDummy.position.set(hx, headY, hz);
    remoteDummy.rotation.set(0, yaw, 0);
    remoteDummy.scale.setScalar(1.08);
    remoteDummy.updateMatrix();
    remoteHeadMesh.setMatrixAt(headCursor, remoteDummy.matrix);
    remoteColor.setHex(palette.head);
    remoteHeadMesh.setColorAt(headCursor, remoteColor);
    headCursor++;
  }

  remoteBodyMesh.count = segCursor;
  remoteHeadMesh.count = headCursor;
  remoteBodyMesh.instanceMatrix.needsUpdate = true;
  remoteHeadMesh.instanceMatrix.needsUpdate = true;
  if (remoteBodyMesh.instanceColor) remoteBodyMesh.instanceColor.needsUpdate = true;
  if (remoteHeadMesh.instanceColor) remoteHeadMesh.instanceColor.needsUpdate = true;

  for (const id of remoteYaw.keys()) {
    if (!seen.has(id)) remoteYaw.delete(id);
  }
}

function updateFruitVisuals(dt) {
  for (let i = 0; i < fruitSlots.length; i++) {
    const slot = fruitSlots[i];
    const fruit = state.foods[i];
    if (!fruit) {
      slot.visible = false;
      continue;
    }
    setFruitSlotKind(slot, fruit.kind || 'apple');
    slot.visible = true;

    fruit.pop = Math.max(0, (fruit.pop ?? 0) - dt * 3.2);
    const p = 1 - fruit.pop;
    const scale = Math.max(0.001, p >= 1 ? 1 : p * (2 - p));

    const x = (fruit.x - HALF) * CELL;
    const z = (fruit.z - HALF) * CELL;
    const y = 0.33 + Math.sin(state.time * 2.1 + i * 1.7) * 0.035;

    slot.position.set(x, y, z);
    slot.scale.setScalar(scale);
    slot.rotation.y += dt * (0.5 + i * 0.04);
  }
}

function updateEnvironment(dt) {
  for (const cloud of clouds) {
    cloud.position.x += cloud.userData.drift * dt;
    if (cloud.position.x > 90) cloud.position.x = -90;
  }
  state.shake *= Math.exp(-5.2 * dt);
  if (state.shake < 0.0005) state.shake = 0;
  state.fovKick *= Math.exp(-6.5 * dt);
  if (Math.abs(state.fovKick) < 0.01) state.fovKick = 0;
  state.headPop *= Math.exp(-9 * dt);
  if (state.headPop < 0.01) state.headPop = 0;
  state.comboPulse *= Math.exp(-8 * dt);
  if (state.comboPulse < 0.01) state.comboPulse = 0;
}

/* ═══════════════════════════════════════════════════════════════
   MINIMAP
   ═══════════════════════════════════════════════════════════════ */
function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawMinimap() {
  const size = minimap.width;
  const pad = 16;
  const cs = (size - pad * 2) / GRID;
  const ctx = mapCtx;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#f8f1dd';
  ctx.fillRect(0, 0, size, size);

  // checkerboard
  for (let z = 0; z < GRID; z++) {
    for (let x = 0; x < GRID; x++) {
      ctx.fillStyle = (x + z) % 2 === 0 ? '#f1e5c6' : '#dbca9f';
      ctx.fillRect(pad + x * cs, pad + z * cs, cs, cs);
    }
  }

  // grid lines
  ctx.strokeStyle = 'rgba(72, 92, 52, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= GRID; i++) {
    const v = pad + i * cs;
    ctx.beginPath();
    ctx.moveTo(v, pad);
    ctx.lineTo(v, size - pad);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pad, v);
    ctx.lineTo(size - pad, v);
    ctx.stroke();
  }

  // border
  ctx.strokeStyle = '#324c2b';
  ctx.lineWidth = 5;
  ctx.strokeRect(pad - 2.5, pad - 2.5, size - pad * 2 + 5, size - pad * 2 + 5);

  // fruit
  const fruitPulse = 1 + Math.sin(state.time * 5.5) * 0.08;
  for (const fruit of state.foods) {
    const fx = pad + (fruit.x + 0.5) * cs;
    const fy = pad + (fruit.z + 0.5) * cs;
    const info = FRUIT_INFO[fruit.kind] || FRUIT_INFO.apple;
    ctx.fillStyle = info.map;
    ctx.beginPath();
    ctx.arc(fx, fy, cs * 0.32 * fruitPulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(fx - cs * 0.1, fy - cs * 0.12, cs * 0.07, 0, Math.PI * 2);
    ctx.fill();
    if (fruit.kind === 'apple' || fruit.kind === 'cherry') {
      ctx.fillStyle = '#4fa33c';
      ctx.fillRect(fx - cs * 0.03, fy - cs * 0.48, cs * 0.2, cs * 0.16);
    }
  }

  // other players (drawn under your own snake)
  for (const remote of remoteSnapshot) {
    const rp = SNAKE_PALETTES[remote.palette] || SNAKE_PALETTES.classic;
    const ra = hexCss(rp.colors[0]);
    const rb = hexCss(rp.colors[1]);
    const rh = hexCss(rp.head);
    const rn = remote.snake.length;
    ctx.globalAlpha = 0.7;
    for (let i = rn - 1; i >= 0; i--) {
      const s = remote.snake[i];
      const px = pad + (s.x + 0.5) * cs;
      const py = pad + (s.z + 0.5) * cs;
      if (i === 0) {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.atan2(remote.dir.z, remote.dir.x));
        ctx.fillStyle = rh;
        ctx.beginPath();
        ctx.moveTo(cs * 0.5, 0);
        ctx.lineTo(-cs * 0.32, cs * 0.36);
        ctx.lineTo(-cs * 0.14, 0);
        ctx.lineTo(-cs * 0.32, -cs * 0.36);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = i % 2 === 0 ? ra : rb;
        roundRect(ctx, px - cs * 0.27, py - cs * 0.27, cs * 0.54, cs * 0.54, cs * 0.12);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // snake
  const palette = SNAKE_PALETTES[state.options.snake] || SNAKE_PALETTES.classic;
  const bodyA = hexCss(palette.colors[0]);
  const bodyB = hexCss(palette.colors[1]);
  const headCss = hexCss(palette.colors[2]);
  const n = state.snake.length;
  for (let i = n - 1; i >= 0; i--) {
    const s = state.snake[i];
    const px = pad + (s.x + 0.5) * cs;
    const py = pad + (s.z + 0.5) * cs;

    if (i === 0) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.atan2(state.dir.z, state.dir.x));
      ctx.fillStyle = headCss;
      ctx.beginPath();
      ctx.moveTo(cs * 0.56, 0);
      ctx.lineTo(-cs * 0.36, cs * 0.4);
      ctx.lineTo(-cs * 0.16, 0);
      ctx.lineTo(-cs * 0.36, -cs * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = i % 2 === 0 ? bodyA : bodyB;
      roundRect(ctx, px - cs * 0.31, py - cs * 0.31, cs * 0.62, cs * 0.62, cs * 0.14);
      ctx.fill();
    }
  }
}

function networkSnapshot(alive) {
  return {
    snake: state.snake.slice(0, MAX_REMOTE_SEGMENTS),
    dir: { x: state.dir.x, z: state.dir.z },
    score: state.score,
    name: state.settings.name,
    boosting: state.boosting,
    palette: state.options.snake,
    // The remote renderer uses this as its interpolation time. Boosting makes
    // the real local step shorter, so send the effective duration.
    stepDuration: state.stepDuration / (state.boosting ? BOOST_MULT : 1),
    alive,
  };
}

/* ═══════════════════════════════════════════════════════════════
   UPDATE
   ═══════════════════════════════════════════════════════════════ */
function update(dt) {
  // Brief slow-motion while the death camera takes over.
  const visualDt = state.mode === 'dying' ? dt * 0.55 : dt;
  state.time += visualDt;

  if (state.mode === 'countdown') {
    state.countdown -= dt;
    const n = Math.ceil(state.countdown);
    if (n > 0 && n !== state.lastCount) {
      state.lastCount = n;
      setCountdownText(String(n));
      audio.beep(false);
    }
    if (state.countdown <= 0) {
      state.mode = 'playing';
      state.stepTimer = 0;
      state.visualT = 0;
      setCountdownText('GO');
      audio.beep(true);
      state.countdownHideTimer = setTimeout(() => {
        countdownEl.classList.remove('active');
        state.countdownHideTimer = null;
      }, 520);
    }
  } else if (state.mode === 'playing') {
    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - dt);
      if (state.comboTimer <= 0) state.combo = 1;
    }

    if (!state.boostHeld) state.boostLocked = false;
    const canBoost =
      state.boostHeld &&
      !state.boostLocked &&
      state.boostMeter > 0.001;

    const wasBoosting = state.boosting;
    state.boosting = canBoost;

    if (canBoost) {
      state.boostMeter = Math.max(0, state.boostMeter - dt * 0.36);
      if (state.boostMeter <= 0.001) {
        state.boostMeter = 0;
        state.boostLocked = true;
        state.boosting = false;
      }
    } else {
      state.boostMeter = Math.min(1, state.boostMeter + dt * 0.14);
    }
    if (state.boosting && !wasBoosting) audio.boost();

    state.stepTimer += dt * (state.boosting ? BOOST_MULT : 1);
    let guard = 0;
    while (state.stepTimer >= state.stepDuration && guard++ < 4) {
      state.stepTimer -= state.stepDuration;
      tick();
      if (state.mode !== 'playing') {
        state.stepTimer = 0;
        break;
      }
    }
    state.visualT = clamp(state.stepTimer / state.stepDuration, 0, 1);
  } else if (state.mode === 'dying') {
    state.deathTimer += dt;
    if (state.deathTimer > 1.6) finishDeath();
  } else if (state.mode === 'menu') {
    state.visualT = 0;
  }

  netTimer += dt;
  if (netTimer >= 0.05) {
    netTimer = 0;
    if (!state.daily.active) {
      if (state.mode === 'playing' || state.mode === 'paused' || state.mode === 'countdown') {
        net.publish(networkSnapshot(true));
      } else if (state.mode === 'dying') {
        net.publish(networkSnapshot(false));
      }
    }
  }

  syncFruitSource();
  updateSnakeVisuals();
  updateRemoteVisuals(visualDt);
  updateLadder();
  updateFruitVisuals(visualDt);
  updateEnvironment(visualDt);
  updateParticles(visualDt);
  updateCamera(visualDt);
  updateHUD();
  drawMinimap();
}

/* ═══════════════════════════════════════════════════════════════
   INPUT
   ═══════════════════════════════════════════════════════════════ */
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const tag = e.target && e.target.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (!typing && (k === ' ' || k.startsWith('arrow'))) e.preventDefault();
  if (e.repeat) return;

  if (screens.design.classList.contains('active')) {
    // Let Enter submit a URL instead of closing the modal while typing.
    if (k === 'escape' || (k === 'enter' && !typing)) closeDesign();
    return;
  }

  if (k === 'a' || k === 'arrowleft') { steer(-1); return; }
  if (k === 'd' || k === 'arrowright') { steer(1); return; }

  if (k === ' ') {
    if (state.mode === 'menu' || state.mode === 'gameover') startGame();
    else if (state.mode === 'playing') state.boostHeld = true;
    return;
  }

  if (k === 'enter') {
    const focusedButton = document.activeElement && document.activeElement.tagName === 'BUTTON';
    if (focusedButton) return;
    if (state.mode === 'menu' || state.mode === 'gameover') startGame();
    else if (state.mode === 'paused') togglePause();
    return;
  }

  if (k === 'p' || k === 'escape') {
    if (state.mode === 'playing' || state.mode === 'paused') togglePause();
    return;
  }

  if (k === 'c') {
    if (state.mode !== 'menu') toggleCamera();
    return;
  }

  if (k === 'm') { toggleMute(); return; }

  if (k === 'r') {
    if (state.mode !== 'menu') startGame();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === ' ' || e.key === 'Spacebar') state.boostHeld = false;
});
window.addEventListener('blur', () => { state.boostHeld = false; });

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'playing') togglePause();
  if (!document.hidden) updateDailyUI();
});
window.addEventListener('focus', () => updateDailyUI());

$('start-btn').addEventListener('click', () => startGame());
$('resume-btn').addEventListener('click', () => togglePause());
$('restart-pause-btn').addEventListener('click', () => startGame());
restartBtn.addEventListener('click', () => startGame());
$('menu-btn').addEventListener('click', () => toMenu());
$('camera-pause-btn').addEventListener('click', () => toggleCamera());
$('menu-pause-btn').addEventListener('click', () => toMenu());
if (dailyBtn) dailyBtn.addEventListener('click', () => startDaily());
if (inviteBtn) inviteBtn.addEventListener('click', () => inviteFriends());
if (roomLeaveBtn) roomLeaveBtn.addEventListener('click', () => leavePrivateRoom());
designBtn.addEventListener('click', () => openDesign('start'));
designPauseBtn.addEventListener('click', () => openDesign('pause'));
designDoneBtn.addEventListener('click', () => closeDesign());
shareBtn.addEventListener('click', () => shareRun());
soundBtn.addEventListener('click', () => toggleMute());
pauseSoundBtn.addEventListener('click', () => toggleMute());
volumeRange.addEventListener('input', () => setVolume(volumeRange.value / 100));

nameInput.addEventListener('input', () => {
  state.settings.name = sanitizePlayerName(nameInput.value);
  saveSettings();
  updateNameUI();
});
nameInput.addEventListener('blur', () => {
  const clean = sanitizePlayerName(nameInput.value);
  state.settings.name = clean;
  nameInput.value = clean;
  saveSettings();
  updateNameUI();
  updateLadder(true);
});
nameInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  nameInput.blur();
});

floorFileBtn.addEventListener('click', () => floorFileInput.click());
floorFileInput.addEventListener('change', () => {
  const file = floorFileInput.files && floorFileInput.files[0];
  floorFileInput.value = '';
  loadFloorFile(file);
});
floorUrlBtn.addEventListener('click', () => loadFloorUrl(floorUrlInput.value));
floorUrlInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  e.stopPropagation();
  loadFloorUrl(floorUrlInput.value);
});
floorRemoveBtn.addEventListener('click', () => removeFloorImage());

function bindHold(el, down, up) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    down();
  });
  const release = (e) => {
    if (e) e.preventDefault();
    up();
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
}

bindHold($('btn-left'), () => steer(-1), () => {});
bindHold($('btn-right'), () => steer(1), () => {});
bindHold(
  $('btn-boost'),
  () => { if (state.mode === 'playing') state.boostHeld = true; },
  () => { state.boostHeld = false; }
);

let touchStartX = 0;
let touchStartY = 0;
let touchActive = false;
canvas.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1) return;
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
  touchActive = true;
}, { passive: true });
canvas.addEventListener('touchend', (e) => {
  if (!touchActive) return;
  touchActive = false;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  if (Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 0.8) {
    steer(dx > 0 ? 1 : -1);
  }
}, { passive: true });

/* ═══════════════════════════════════════════════════════════════
   RESIZE / LOOP
   ═══════════════════════════════════════════════════════════════ */
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse ? 1.5 : 2));
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);

let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.0005, (now - lastTime) / 1000));
  lastTime = now;
  update(dt);
  renderer.render(scene, camera);
}

/* ═══════════════════════════════════════════════════════════════
   BOOT
   ═══════════════════════════════════════════════════════════════ */
resetGame();
state.mode = 'menu';
state.menuAngle = 0.6;
applyMapSize(state.options.mapSize);
resetGame();
updateShadowBounds();
updateMapLabel();
initFloor();
ensureDesignUI();
updateDesignUI();
applyOptions();
startBest.textContent = padScore(state.best);
bestEl.textContent = padScore(state.best);
updateCamLabel();
applyAudioSettings();
showScreen('start');
updateDailyUI();

net.onLobby((lobby) => {
  if (net.status !== 'online') return;
  // Daily runs ignore the shared lobby for their whole attempt.
  if (state.daily.active) return;
  let changed = false;
  if (state.options.mapSize !== lobby.mapSize) {
    state.options.mapSize = lobby.mapSize;
    changed = true;
  }
  if (state.options.fruitCount !== lobby.fruitCount) {
    state.options.fruitCount = lobby.fruitCount;
    changed = true;
  }
  if (changed) {
    saveOptions();
    updateDesignUI();
    state.appliedWorldRev = -1;
  }

  if (lobby.mapSize !== GRID) {
    if (state.mode === 'playing' || state.mode === 'paused' || state.mode === 'countdown' || state.mode === 'dying') {
      // Only possible when reconnecting to a relay whose lobby differs from
      // the run in progress, so restart cleanly on the shared board.
      setGridSize(lobby.mapSize);
      toast('LOBBY MAP CHANGED — RESTARTING');
      startGame();
      return;
    }
    applyMapSize(lobby.mapSize);
  } else {
    state.pendingMapSize = null;
  }
});

net.onLobbyLocked(() => {
  if (state.daily.active) return;
  toast('MAP LOCKED — RUN IN PROGRESS');
  updateDesignUI();
});

net.onStatus((info) => {
  updateNetworkHUD();
  if (info.status !== 'online') updateLadder(true);
  if (state.daily.active) return;
  if (info.status === 'online') {
    // A room switch just showed its own confirmation toast; keep online
    // count announcements quiet for a moment so they don't replace it.
    if (suppressOnlineToast) return;
    toast(info.count > 1 ? `MULTIPLAYER · ${info.count} SNAKES` : 'MULTIPLAYER ONLINE');
  } else if (info.status === 'offline') {
    toast('SERVER OFFLINE — SOLO RUN');
  } else if (info.status === 'full') {
    toast('GARDEN FULL — SOLO RUN');
  }
});
net.onRoom((info) => {
  if (info.supported !== false) applyRoomToUrl(info.code);
  updateRoomUI();
  updateNetworkHUD();
  updateLadder(true);
});
net.init();
updateNetworkHUD();
updateRoomUI();

if (new URLSearchParams(location.search).has('debug')) {
  window.__snake = {
    state,
    die,
    achievements: ACHIEVEMENTS,
    checkAchievements,
    updateStatsUI,
    spawnFood: spawnFruit,
    spawnFruit,
    syncFruitCount,
    net,
    haptic,
    startDaily,
    daily: loadDaily,
    DAILY_RULES,
    localDateKey,
    previousDateKey,
    hashSeed,
    makeRng,
    gameRandom,
    inviteFriends,
    leavePrivateRoom,
    makeRoomCode,
    roomInviteUrl,
    get remoteSnapshot() { return remoteSnapshot; },
    get remoteRenderCount() {
      return { body: remoteBodyMesh.count, heads: remoteHeadMesh.count };
    },
  };
}

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is optional */ });
  });
}
requestAnimationFrame(animate);
