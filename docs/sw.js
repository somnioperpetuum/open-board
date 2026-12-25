// Works offline. Each version keeps its own complete set of files, checked by hash, so versions never mix.
// FILES is written by `npm run stamp`.
const FILES = {
  "css/app.css": "sha256-6oA4a3OrKG1FOUd40A6Ewd8SkeiBYO+f0FxtIjI8oYY=",
  "data/ideas.json": "sha256-5bhrMwMLymF1/Wu+iD0I+V+YXn3PKlaYNNyu4DnLqtc=",
  "data/lessons.json": "sha256-LOKZiQ7z6yxtOTFwPCeoaCP6NoBdOaURijk+8NQ8F/c=",
  "data/miniatures.json": "sha256-g5x6TbCPJH0Wn7C0OxZQU1c7dGwwCO+ray710NAt38A=",
  "data/openings.json": "sha256-vF8B6LKOWt0PLfpnuLAd2mE91m51GWjdiQ3jzrvCtxE=",
  "data/puzzles.json": "sha256-K/nYbGCDzkDiagIJC996PR+eis7iW6fkVfZdCf5ilEE=",
  "icon-192.png": "sha256-AzIO7su87qm2pG5WZsS7cxA7kl1IF+hkd0pXA3vll8M=",
  "icon-512.png": "sha256-QZlBH4T4m6ccAIfCVktkPdfxisQumKEu96BtND+F/8k=",
  "icon.svg": "sha256-I+b6/6JS9FUb99kVZ4iuo8n1zCS+qruqojoCbfhnxKo=",
  "index.html": "sha256-0IVEsUdwa+4+0aaaD+M8Q70Jv93SVt5UZwi0/shBLo0=",
  "js/app.js": "sha256-pii5x7/OZOaxwO35IS1IsySxXcH4kKrBHcC8bDFZzuY=",
  "js/core.js": "sha256-FDoFczniRaeAtpw+icaauSKt+0JhgeN8iPCzF9lwC3k=",
  "js/engine.js": "sha256-hVVeNzXojK79BlDlFUJoPozQcZGn4MqWGFl8Cxie4JA=",
  "js/games.js": "sha256-D5Aa8yM5XoU3aF4tPFokI1RrtTR9XAddaW7s2rpyCWg=",
  "js/library.js": "sha256-dKTt53jIrildokXU5d4u6MYxKJnLchpsTx260w53SAY=",
  "js/menu.js": "sha256-dTna0tXPTT6PViBqk2xAdf1arIsjQZvrqLZ5lri+Xy8=",
  "js/openings.js": "sha256-XqVrlxZ0vpO0TLFojdRnSXcMyiWvU2i4mGFkhxOMZ8I=",
  "js/puzzles.js": "sha256-GFzcwe+QHbnKBPiJ3NjWoubLvXpiR11dOU3oeL6a/qc=",
  "js/repertoire.js": "sha256-Oc2u5qfEEjKmvSm9w55Y9SXFMjKTACobwDPz1jtU6Hk=",
  "js/review.js": "sha256-J89qr6MtGdrL2QpIWA3+qwzbEUF2MpKN+DE8TZzo39A=",
  "js/session.js": "sha256-3PWmWx9Dj4NSjjpkSzju0sa+QCQzrT5PYKRl3VzB8II=",
  "js/srs.js": "sha256-wv4+RTDA/Edbnk6ZmpACDfgHW5Q5OVjijz4DX354czw=",
  "js/store.js": "sha256-P0ORuycyvQItzYanLAPHCoOB1eKDVE8OORWB0J9UpFM=",
  "js/vary.js": "sha256-js69P8q2BTDIG32GPxx6bYMZXOzboM9rMrCcEKYlSnU=",
  "manifest.webmanifest": "sha256-KRMhkVL834t/kFhkcqA6oouDyC22r6AYXJ2B372xT7A=",
  "robots.txt": "sha256-Mx6pCQ2wyfb1l72YQP1bFxgw9uCzuhyyTfqR8Mla7cE=",
  "vendor/chess.js": "sha256-dsfDTw4umrB2Uhpdb+eGqczlN7sbbynTKpyZcLWyMtI=",
  "vendor/chessground.base.css": "sha256-d8v9Zfmz9k8xCguOqw407582QXLk9nj8BcEUs4WjQaY=",
  "vendor/chessground.min.js": "sha256-kVRX4aa4Sr2XeNPqUxep/Mr1n0yqeBlu+9kvWGwPDps=",
  "vendor/pieces.css": "sha256-qC445QC1UqpJBU4edlikzY32snVWibch90Qm2yAnNWk="
};
const VERSION = '505967f905';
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
