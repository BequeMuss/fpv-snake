import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ═══════════════════════════════════════════════════════════════
   CONFIG
   ═══════════════════════════════════════════════════════════════ */
const GRID = 25;
const CELL = 1;
const HALF = (GRID - 1) / 2;
const BOUND = GRID / 2;
const MAX_LEN = 300;
const START_LEN = 5;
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
const screens = {
  start: $('screen-start'),
  pause: $('screen-pause'),
  over: $('screen-over'),
};
const startBest = $('start-best');
const overScore = $('over-score');
const overLength = $('over-length');
const overFood = $('over-food');
const overBest = $('over-best');
const overReason = $('over-reason');
const recordBadge = $('record-badge');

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

/* ═══════════════════════════════════════════════════════════════
   AUDIO — chiptune sound
   ═══════════════════════════════════════════════════════════════ */
const audio = {
  ctx: null,
  master: null,
  musicGain: null,
  muted: false,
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
    master.gain.value = this.muted ? 0 : 0.5;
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

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.03);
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
  food: null,
  foodPop: 0,
  score: 0,
  best: loadBest(),
  bestBefore: 0,
  combo: 1,
  comboTimer: 0,
  foods: 0,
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
  visualYaw: 0,
  prevVisualYaw: 0,
  roll: 0,
  cameraMode: 'fpv',
  cameraReady: false,
  time: 0,
  menuAngle: 0.6,
  audioMuted: false,
  countdownHideTimer: null,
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

  g.strokeStyle = 'rgba(72, 92, 52, 0.26)';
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
{
  const geo = new THREE.SphereGeometry(180, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir },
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
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 zenith = vec3(0.17, 0.47, 0.82);
        vec3 mid = vec3(0.49, 0.75, 0.96);
        vec3 horizon = vec3(0.98, 0.92, 0.78);
        vec3 col = mix(horizon, mid, smoothstep(0.46, 0.6, h));
        col = mix(col, zenith, smoothstep(0.6, 0.96, h));

        float sunAmt = pow(max(dot(d, normalize(uSunDir)), 0.0), 120.0);
        col += vec3(1.0, 0.79, 0.46) * sunAmt * 0.8;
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
}

{
  const sunSprite = new THREE.Sprite(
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
{
  let seed = 2481;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const cloudMat = new THREE.MeshStandardMaterial({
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
{
  const grassMat = new THREE.MeshStandardMaterial({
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

{
  const boardMat = new THREE.MeshStandardMaterial({
    map: makeBoardTexture(),
    color: 0xf2e8d4,
    roughness: 0.96,
    metalness: 0,
  });
  const board = new THREE.Mesh(new THREE.BoxGeometry(GRID, 0.18, GRID), boardMat);
  board.position.y = -0.09;
  board.receiveShadow = true;
  board.castShadow = true;
  scene.add(board);
}

const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b6a45, roughness: 0.8, metalness: 0 });
const woodDarkMat = new THREE.MeshStandardMaterial({ color: 0x7c5134, roughness: 0.85, metalness: 0 });
{
  const railNS = new RoundedBoxGeometry(GRID + 0.9, 0.42, 0.5, 3, 0.07);
  const railEW = new RoundedBoxGeometry(0.5, 0.42, GRID + 0.9, 3, 0.07);
  const off = BOUND + 0.25;
  for (const sz of [-1, 1]) {
    const rail = new THREE.Mesh(railNS, woodMat);
    rail.position.set(0, 0.21, sz * off);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(railEW, woodMat);
    rail.position.set(sx * off, 0.21, 0);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }

  const postGeo = new RoundedBoxGeometry(0.68, 0.72, 0.68, 3, 0.09);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, woodDarkMat);
      post.position.set(sx * off, 0.36, sz * off);
      post.castShadow = true;
      post.receiveShadow = true;
      scene.add(post);
    }
  }

  // little end caps on the posts
  const capGeo = new THREE.BoxGeometry(0.78, 0.08, 0.78);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cap = new THREE.Mesh(capGeo, woodMat);
      cap.position.set(sx * off, 0.76, sz * off);
      cap.castShadow = true;
      scene.add(cap);
    }
  }
}

/* ═══════════════════════════════════════════════════════════════
   GARDEN — trees, bushes, flowers, hills
   ═══════════════════════════════════════════════════════════════ */
{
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

  const treeAngles = [];
  for (let i = 0; i < 21; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 17.5 + rand() * 22;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const s = 0.8 + rand() * 0.95;

    const group = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 0.65;
    trunk.castShadow = radius < 26;
    group.add(trunk);

    const blobs = 2 + ((rand() * 2) | 0);
    for (let b = 0; b < blobs; b++) {
      const blob = new THREE.Mesh(canopyGeo, canopyMats[(rand() * canopyMats.length) | 0]);
      blob.position.set((rand() - 0.5) * 0.9, 1.45 + b * 0.45, (rand() - 0.5) * 0.9);
      const bs = 0.7 + rand() * 0.3;
      blob.scale.set(bs, bs * (0.85 + rand() * 0.25), bs);
      blob.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      blob.castShadow = radius < 26;
      blob.receiveShadow = true;
      group.add(blob);
    }
    group.position.set(x, 0, z);
    group.scale.setScalar(s);
    group.rotation.y = rand() * Math.PI * 2;
    scene.add(group);
    treeAngles.push({ x, z });
  }

  // bushes just outside the rim
  for (let i = 0; i < 14; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 14.4 + rand() * 2.2;
    const bush = new THREE.Mesh(canopyGeo, canopyMats[(rand() * canopyMats.length) | 0]);
    bush.position.set(Math.cos(angle) * radius, 0.22, Math.sin(angle) * radius);
    bush.scale.set(0.45 + rand() * 0.35, 0.35 + rand() * 0.25, 0.45 + rand() * 0.35);
    bush.rotation.y = rand() * Math.PI;
    bush.castShadow = true;
    bush.receiveShadow = true;
    scene.add(bush);
  }

  // flowers
  const flowerGeo = new THREE.IcosahedronGeometry(0.08, 0);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: false });
  const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, 110);
  const dummy = new THREE.Object3D();
  const flowerColors = [0xffffff, 0xffd75e, 0xff8fb0, 0xd8a3ff];
  const cTmp = new THREE.Color();
  for (let i = 0; i < 110; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 13.8 + rand() * 19;
    dummy.position.set(Math.cos(angle) * radius, 0.05, Math.sin(angle) * radius);
    dummy.scale.setScalar(0.7 + rand() * 0.8);
    dummy.rotation.y = rand() * Math.PI;
    dummy.updateMatrix();
    flowerMesh.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(flowerColors[(rand() * flowerColors.length) | 0]);
    flowerMesh.setColorAt(i, cTmp);
  }
  flowerMesh.instanceColor.needsUpdate = true;
  flowerMesh.receiveShadow = true;
  scene.add(flowerMesh);

  // distant hills
  const hillMats = [
    new THREE.MeshStandardMaterial({ color: 0x8cc66d, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x78b45c, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x9bd47c, roughness: 1, flatShading: true }),
  ];
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + rand() * 0.4;
    const radius = 74 + rand() * 24;
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), hillMats[i % hillMats.length]);
    hill.scale.set(26 + rand() * 20, 9 + rand() * 7, 18 + rand() * 14);
    hill.position.set(Math.cos(angle) * radius, -2.5, Math.sin(angle) * radius);
    hill.rotation.y = rand() * Math.PI;
    scene.add(hill);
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

{
  const cA = new THREE.Color(0x63c24a);
  const cB = new THREE.Color(0x50a63a);
  const cC = new THREE.Color(0x438c31);
  for (let i = 0; i < MAX_LEN; i++) {
    const u = Math.min(1, i / 55);
    const col = i % 2 === 0 ? cA.clone() : cB.clone();
    col.lerp(cC, u * 0.55);
    bodyMesh.setColorAt(i, col);
  }
  if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;
}

const headGroup = new THREE.Group();
const headMesh = new THREE.Mesh(
  new RoundedBoxGeometry(0.9, 0.58, 0.9, 3, 0.13),
  new THREE.MeshStandardMaterial({ color: 0x74cf55, roughness: 0.5, metalness: 0.03 })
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

/* ═══════════════════════════════════════════════════════════════
   APPLE
   ═══════════════════════════════════════════════════════════════ */
const appleGroup = new THREE.Group();
{
  const apple = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xd63f37, roughness: 0.36, metalness: 0.06 })
  );
  apple.scale.set(1, 0.92, 1);
  apple.castShadow = true;
  apple.receiveShadow = true;
  appleGroup.add(apple);

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.034, 0.18, 5),
    new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 })
  );
  stem.position.set(0, 0.32, 0);
  stem.rotation.z = 0.18;
  stem.castShadow = true;
  appleGroup.add(stem);

  const leaf = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 7, 5),
    new THREE.MeshStandardMaterial({ color: 0x4fa33c, roughness: 0.75, flatShading: true })
  );
  leaf.scale.set(1.5, 0.28, 0.7);
  leaf.position.set(0.14, 0.39, 0);
  leaf.rotation.z = -0.4;
  leaf.castShadow = true;
  appleGroup.add(leaf);

  const shine = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 })
  );
  shine.position.set(-0.11, 0.12, -0.22);
  appleGroup.add(shine);
}
scene.add(appleGroup);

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
function spawnFood(first = false) {
  const occupied = new Set(state.snake.map((c) => c.x * GRID + c.z));
  const head = state.snake[0] || { x: HALF, z: HALF };
  let fx = HALF;
  let fz = HALF - 3;

  if (!first) {
    let ok = false;
    for (let tries = 0; tries < 400; tries++) {
      fx = (Math.random() * GRID) | 0;
      fz = (Math.random() * GRID) | 0;
      const dist = Math.abs(fx - head.x) + Math.abs(fz - head.z);
      if (!occupied.has(fx * GRID + fz) && dist >= 5) {
        ok = true;
        break;
      }
    }
    if (!ok) {
      for (let tries = 0; tries < 200; tries++) {
        fx = (Math.random() * GRID) | 0;
        fz = (Math.random() * GRID) | 0;
        if (!occupied.has(fx * GRID + fz)) break;
      }
    }
  }

  state.food = { x: fx, z: fz };
  state.foodPop = 1;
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
  state.foods = 0;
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
  state.shake = 0;
  state.countdown = 0;
  state.lastCount = 0;
  spawnFood(true);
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

function updateHUD() {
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
  }

  document.body.classList.toggle('playing', state.mode === 'playing');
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
function startGame() {
  audio.init();
  audio.click();
  if (state.countdownHideTimer) {
    clearTimeout(state.countdownHideTimer);
    state.countdownHideTimer = null;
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
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function toMenu() {
  resetGame();
  state.mode = 'menu';
  state.menuAngle = 0.6;
  countdownEl.classList.remove('active');
  showScreen('start');
  startBest.textContent = padScore(state.best);
  updateHUD();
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

function toggleMute() {
  state.audioMuted = !state.audioMuted;
  audio.init();
  audio.setMuted(state.audioMuted);
  toast(state.audioMuted ? 'SOUND OFF' : 'SOUND ON');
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

  const head = state.snake[0];
  const hp = cellToWorld(head);
  state.crashPos = new THREE.Vector3(hp.x, 0.4, hp.z);

  spawnParticles(hp.x, 0.55, hp.z, 90, [0xd9453d, 0x7ecf5c, 0xf7f0dc, 0xffd66b], 5.4);
  audio.death();
  flash('rgba(217,69,61,0.6)', 0.4);
  comboBadge.classList.remove('show');
  state.menuAngle = 0.6;
}

function finishDeath() {
  state.mode = 'gameover';
  const record = state.score > state.bestBefore && state.score > 0;
  if (state.score > state.best) {
    state.best = state.score;
    saveBest(state.best);
  }
  overScore.textContent = state.score.toLocaleString('en-US');
  overLength.textContent = String(state.snake.length);
  overFood.textContent = String(state.foods);
  overBest.textContent = state.best.toLocaleString('en-US');
  overReason.textContent = state.deathReason;
  recordBadge.classList.toggle('show', record);
  startBest.textContent = padScore(state.best);
  updateHUD();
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

  const ate = state.food && state.food.x === nx && state.food.z === nz;
  const old = state.snake;
  const next = [{ x: nx, z: nz }, ...old];
  if (willGrow) state.pendingGrowth--;
  else next.pop();

  state.prevSnake = next.map((_, i) => old[Math.min(i, old.length - 1)]);
  state.snake = next;

  if (ate) {
    const foodPos = cellToWorld(state.food);
    state.foods++;
    state.pendingGrowth += FOOD_GROWTH;
    state.maxLen = Math.max(state.maxLen, state.snake.length);

    if (state.comboTimer > 0) state.combo = Math.min(9, state.combo + 1);
    else state.combo = 1;
    state.comboTimer = COMBO_WINDOW;

    const points = 10 * state.combo;
    state.score += points;
    if (state.score > state.best) {
      state.best = state.score;
      saveBest(state.best);
    }

    state.stepDuration = Math.max(MIN_STEP, BASE_STEP - state.foods * 0.0015);
    state.stepTimer = Math.min(state.stepTimer, state.stepDuration);
    state.shake = Math.max(state.shake, 0.06);

    const px = foodPos.x + state.dir.x * 1.05;
    const pz = foodPos.z + state.dir.z * 1.05;
    spawnParticles(px, 0.58, pz, 64, [0xd9453d, 0x7ecf5c, 0xf7f0dc, 0xffd66b], 2.5);
    flash('rgba(255,220,150,0.55)', 0.2);
    audio.eat(state.combo);
    scorePopup(points, state.combo);
    spawnFood(false);
  }

  state.maxLen = Math.max(state.maxLen, state.snake.length);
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
    desiredPos.set(
      Math.cos(state.menuAngle) * 19.5,
      11.2 + Math.sin(state.menuAngle * 0.7) * 0.6,
      Math.sin(state.menuAngle) * 19.5
    );
    lookTarget.set(0, 0.3, 0);
    targetFov = 52;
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

    dummy.position.set(x, bobY, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(pulse);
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

function updateAppleVisuals(dt) {
  if (!state.food) {
    appleGroup.visible = false;
    return;
  }
  appleGroup.visible = true;
  state.foodPop = Math.max(0, state.foodPop - dt * 3.2);

  const p = 1 - state.foodPop;
  const pop = Math.min(1, 1 + (p - 1) * Math.exp(-3) * 0); // simple rise
  const scale = Math.max(0.001, pop === 1 ? 1 : p * (2 - p));

  const x = (state.food.x - HALF) * CELL;
  const z = (state.food.z - HALF) * CELL;
  const y = 0.33 + Math.sin(state.time * 2.1) * 0.035;

  appleGroup.position.set(x, y, z);
  appleGroup.scale.setScalar(scale);
  appleGroup.rotation.y += dt * 0.55;
}

function updateEnvironment(dt) {
  for (const cloud of clouds) {
    cloud.position.x += cloud.userData.drift * dt;
    if (cloud.position.x > 90) cloud.position.x = -90;
  }
  state.shake *= Math.exp(-5.2 * dt);
  if (state.shake < 0.0005) state.shake = 0;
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

  // apple
  if (state.food) {
    const fx = pad + (state.food.x + 0.5) * cs;
    const fy = pad + (state.food.z + 0.5) * cs;
    const pulse = 1 + Math.sin(state.time * 5.5) * 0.08;
    ctx.fillStyle = '#d9453d';
    ctx.beginPath();
    ctx.arc(fx, fy, cs * 0.32 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4fa33c';
    ctx.fillRect(fx - cs * 0.03, fy - cs * 0.48, cs * 0.2, cs * 0.16);
  }

  // snake
  const n = state.snake.length;
  for (let i = n - 1; i >= 0; i--) {
    const s = state.snake[i];
    const px = pad + (s.x + 0.5) * cs;
    const py = pad + (s.z + 0.5) * cs;

    if (i === 0) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.atan2(state.dir.z, state.dir.x));
      ctx.fillStyle = '#2f6b2b';
      ctx.beginPath();
      ctx.moveTo(cs * 0.56, 0);
      ctx.lineTo(-cs * 0.36, cs * 0.4);
      ctx.lineTo(-cs * 0.16, 0);
      ctx.lineTo(-cs * 0.36, -cs * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      const shade = i % 2 === 0 ? '#63c24a' : '#54ad3e';
      ctx.fillStyle = shade;
      roundRect(ctx, px - cs * 0.31, py - cs * 0.31, cs * 0.62, cs * 0.62, cs * 0.14);
      ctx.fill();
    }
  }
}

/* ═══════════════════════════════════════════════════════════════
   UPDATE
   ═══════════════════════════════════════════════════════════════ */
function update(dt) {
  state.time += dt;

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

  updateSnakeVisuals();
  updateAppleVisuals(dt);
  updateEnvironment(dt);
  updateParticles(dt);
  updateCamera(dt);
  updateHUD();
  drawMinimap();
}

/* ═══════════════════════════════════════════════════════════════
   INPUT
   ═══════════════════════════════════════════════════════════════ */
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
  if (e.repeat) return;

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
});

$('start-btn').addEventListener('click', () => startGame());
$('resume-btn').addEventListener('click', () => togglePause());
$('restart-pause-btn').addEventListener('click', () => startGame());
$('restart-btn').addEventListener('click', () => startGame());
$('menu-btn').addEventListener('click', () => toMenu());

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
startBest.textContent = padScore(state.best);
bestEl.textContent = padScore(state.best);
updateCamLabel();
showScreen('start');
if (new URLSearchParams(location.search).has('debug')) {
  window.__snake = { state, spawnFood };
}
requestAnimationFrame(animate);
