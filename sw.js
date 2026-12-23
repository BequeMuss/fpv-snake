/* Service worker: keeps SNAKE 3D playable offline after the first visit.
   Same-origin GETs go to the network first so updates show up immediately,
   then fall back to the cached copy when the network is unavailable. */
const CACHE = 'snake-3d-v1';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './main.js',
  './multiplayer.js',
  './config.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './vendor/socket.io.min.js',
  './vendor/three.module.js',
  './vendor/addons/geometries/RoundedBoxGeometry.js',
  './vendor/addons/postprocessing/EffectComposer.js',
  './vendor/addons/postprocessing/MaskPass.js',
  './vendor/addons/postprocessing/OutputPass.js',
  './vendor/addons/postprocessing/Pass.js',
  './vendor/addons/postprocessing/RenderPass.js',
  './vendor/addons/postprocessing/ShaderPass.js',
  './vendor/addons/postprocessing/UnrealBloomPass.js',
  './vendor/addons/shaders/CopyShader.js',
  './vendor/addons/shaders/LuminosityHighPassShader.js',
  './vendor/addons/shaders/OutputShader.js',
  './vendor/fonts/orbitron.woff2',
  './vendor/fonts/press-start-2p.woff2',
  './vendor/fonts/rajdhani-400.woff2',
  './vendor/fonts/rajdhani-500.woff2',
  './vendor/fonts/rajdhani-600.woff2',
  './vendor/fonts/rajdhani-700.woff2',
  './vendor/fonts/vt323.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((hit) => {
          if (hit) return hit;
          if (req.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        })
      )
  );
});
