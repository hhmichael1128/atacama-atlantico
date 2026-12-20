// Atacama to Atlantico: offline cache.
// The page: network first, so updates show up; the saved copy when offline.
// App files and Leaflet: saved on install.
// Map tiles: saved as you view them (no bulk download), capped at MAX_TILES.
const VERSION = '2026-12-20a';
const CORE = 'core-' + VERSION;
const TILES = 'tiles-v1';
const MAX_TILES = 3000;
const APP_FILES = ['./', './index.html', './manifest.webmanifest',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png', './icons/favicon-32.png'];
const CDN_FILES = ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];
const TILE_HOSTS = ['tile.openstreetmap.org', 'tile.opentopomap.org', 'services.arcgisonline.com'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CORE);
    await c.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' })));
    await Promise.all(CDN_FILES.map(async (u) => {
      try { const r = await fetch(new Request(u, { mode: 'cors' })); if (r.ok) await c.put(u, r); } catch (err) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('core-') && k !== CORE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function isTile(url) { return TILE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h)); }

async function trimTiles(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}

async function pageFirst(req) {
  const c = await caches.open(CORE);
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    // GitHub Pages tells browsers to reuse a page for 10 minutes; ask the server every time instead
    const r = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin', signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) await c.put('./index.html', r.clone());
    return r;
  } catch (err) {
    return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
  }
}

async function tile(req) {
  const c = await caches.open(TILES);
  const hit = await c.match(req.url);
  if (hit) return hit;
  try {
    const r = await fetch(new Request(req.url, { mode: 'cors', credentials: 'omit' }));
    if (r.ok) { await c.put(req.url, r.clone()); trimTiles(c); }
    return r;
  } catch (err) {
    try { return await fetch(req); } catch (err2) { return Response.error(); }
  }
}

async function cacheFirst(req) {
  const c = await caches.open(CORE);
  const hit = await c.match(req.url) || await c.match(req);
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r.ok && (r.type === 'basic' || r.type === 'cors')) await c.put(req, r.clone());
    return r;
  } catch (err) { return Response.error(); }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') { e.respondWith(pageFirst(req)); return; }
  if (isTile(url)) { e.respondWith(tile(req)); return; }
  if (url.origin === self.location.origin || url.hostname === 'unpkg.com') { e.respondWith(cacheFirst(req)); return; }
});
