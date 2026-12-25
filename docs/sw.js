// Works offline. Each version keeps its own complete set of files, checked by hash, so versions never mix.
// FILES is written by `npm run stamp`.
const FILES = {
  "css/app.css": "sha256-E8KvVgne/Ky7UC5eqlkulfSkADyA0h3bwr3EJEMVaOk=",
  "data/ideas.json": "sha256-5bhrMwMLymF1/Wu+iD0I+V+YXn3PKlaYNNyu4DnLqtc=",
  "data/lessons.json": "sha256-LOKZiQ7z6yxtOTFwPCeoaCP6NoBdOaURijk+8NQ8F/c=",
  "data/miniatures.json": "sha256-g5x6TbCPJH0Wn7C0OxZQU1c7dGwwCO+ray710NAt38A=",
  "data/puzzles.json": "sha256-K/nYbGCDzkDiagIJC996PR+eis7iW6fkVfZdCf5ilEE=",
  "icon-192.png": "sha256-AzIO7su87qm2pG5WZsS7cxA7kl1IF+hkd0pXA3vll8M=",
  "icon-512.png": "sha256-QZlBH4T4m6ccAIfCVktkPdfxisQumKEu96BtND+F/8k=",
  "icon.svg": "sha256-I+b6/6JS9FUb99kVZ4iuo8n1zCS+qruqojoCbfhnxKo=",
  "index.html": "sha256-o6NUJOP+bMDtVmAehpINE234mSuVtFmRq6Qn/ezK1Oo=",
  "js/app.js": "sha256-7itYW18vsUW2RS9oP+YnmRD5DOxEW+4gSKETHme7Np4=",
  "js/core.js": "sha256-5MlwtpcBIWfVJJtHfruZgn1uNHIZJuq/FcBqg5l0df0=",
  "js/engine.js": "sha256-hVVeNzXojK79BlDlFUJoPozQcZGn4MqWGFl8Cxie4JA=",
  "js/games.js": "sha256-4zPoCfEi/YvwpDvdC5V/5aJHCmXGrRjHUAZOO9DvCvk=",
  "js/library.js": "sha256-mvkyJEWOU2b56qaS+2eN2KSUfCW5zR6zzuOIAYyJjR8=",
  "js/menu.js": "sha256-AzYu8mO20y9oA6OGsIXahZEIeyh9nJiaN7bXBGZXYvU=",
  "js/puzzles.js": "sha256-5C7EqkSGMYcBcNsiT11SvM2E7nWe8wSZ3jxq9Xvr4ak=",
  "js/repertoire.js": "sha256-yRF9+vqDqw+CYDr+YtYmxy3zOx/7dp1jlOWcZi4TqUM=",
  "js/review.js": "sha256-O19D0csN/d64pjrv3NNGbqe0PrHldu9NcWrYz/gEmtI=",
  "js/srs.js": "sha256-bn756QG1VovkLhjCiwIuOVZINcvdf8giw+N0TVqQwoU=",
  "js/starter.js": "sha256-BUqJcU0JLaTXRdO5FdBB03C1ps3focRsUxnh1RhupRk=",
  "js/store.js": "sha256-RS2OkCEUzwmZDCZH+c1rbDtBn2iVzqNzFKVobqhSS1w=",
  "manifest.webmanifest": "sha256-KRMhkVL834t/kFhkcqA6oouDyC22r6AYXJ2B372xT7A=",
  "robots.txt": "sha256-Mx6pCQ2wyfb1l72YQP1bFxgw9uCzuhyyTfqR8Mla7cE=",
  "vendor/chess.js": "sha256-dsfDTw4umrB2Uhpdb+eGqczlN7sbbynTKpyZcLWyMtI=",
  "vendor/chessground.base.css": "sha256-d8v9Zfmz9k8xCguOqw407582QXLk9nj8BcEUs4WjQaY=",
  "vendor/chessground.min.js": "sha256-kVRX4aa4Sr2XeNPqUxep/Mr1n0yqeBlu+9kvWGwPDps=",
  "vendor/pieces.css": "sha256-qC445QC1UqpJBU4edlikzY32snVWibch90Qm2yAnNWk="
};
const VERSION = '955d558b49';
const CACHE = `openboard-app-${VERSION}`;
const ENGINE = 'openboard-engine-sf10';
const ENGINE_FILES = ['vendor/stockfish.wasm.js', 'vendor/stockfish.wasm'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(Object.entries(FILES).map(([u, integrity]) => new Request(u, { cache: 'reload', integrity })));
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Only this app's old caches. Other projects may live on the same address.
    for (const k of await caches.keys()) if (k.startsWith('openboard') && k !== CACHE && k !== ENGINE) await caches.delete(k);
    await self.clients.claim();
  })());
  caches.open(ENGINE).then(async (c) => { for (const f of ENGINE_FILES) if (!(await c.match(f))) await c.add(f); }).catch(() => {});
});

self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  let path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (path === '') path = 'index.html';
  if (ENGINE_FILES.includes(path)) {
    e.respondWith(caches.open(ENGINE).then(async (c) => {
      const saved = await c.match(path);
      if (saved) return saved;
      const res = await fetch(e.request);
      if (res.ok) c.put(path, res.clone());
      return res;
    }));
  } else if (path in FILES) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(path)).then((r) => r || fetch(e.request)));
  }
});
