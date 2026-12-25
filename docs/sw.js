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
  "index.html": "sha256-ccxrx825sgHCGVlSdB4p56pQCS5HwZry9kLfgRsMFYY=",
  "js/app.js": "sha256-E1Hww7cwgfB5nwAMJ4XHz4RWXlNcgR9l+IY2lQKtLdk=",
  "js/config.js": "sha256-DGkyMkmzInLkPwFZDwZqq7yD090xczEkF1HqIfeUwA4=",
  "js/core.js": "sha256-DdDx4Tbs5tJr15KmLjAGpnrKtaa0Wo7jFCNBw1aRE4s=",
  "js/engine.js": "sha256-hVVeNzXojK79BlDlFUJoPozQcZGn4MqWGFl8Cxie4JA=",
  "js/games.js": "sha256-D5Aa8yM5XoU3aF4tPFokI1RrtTR9XAddaW7s2rpyCWg=",
  "js/library.js": "sha256-wpn3/OvMHNYc+dB/xiQ1Y+p8Z9Y5oOj52zZsJHUYgco=",
  "js/menu.js": "sha256-/e0gNpX0wnsbD1b4DAs8f15kQ8CXy5ih4kVw8vo7QjE=",
  "js/merge.js": "sha256-V7cHCjfJz87ffKMk3PrPxj2SLSaCqyxAkgDGjEXNH+w=",
  "js/openings.js": "sha256-XqVrlxZ0vpO0TLFojdRnSXcMyiWvU2i4mGFkhxOMZ8I=",
  "js/puzzles.js": "sha256-uFiMJegTwS5Mu5vQBvSfAuUyV0esCgft6ePo7Y+FNPE=",
  "js/repertoire.js": "sha256-wmjG3lt9uoYA0cPS6T0Zax6LlT293ES1YvDnoa3Ej9A=",
  "js/review.js": "sha256-J89qr6MtGdrL2QpIWA3+qwzbEUF2MpKN+DE8TZzo39A=",
  "js/session.js": "sha256-TgGT6C1xsIiMiD1IK9/8ae6+jAS5iPgsqnH6A4sUAF8=",
  "js/srs.js": "sha256-XrBUXjl5ZzTjILbj9VgWmtFpZZpRr8az+g3eY+QkkN8=",
  "js/store.js": "sha256-eKa7ZcchFqMssqluJG6sFIHu2nLQIuPZKQkbdSp31gA=",
  "js/sync.js": "sha256-se7lEcSVfEqLbNOl7jCRPhkg+MIQTo6i0YTVEmuRHEg=",
  "js/vary.js": "sha256-js69P8q2BTDIG32GPxx6bYMZXOzboM9rMrCcEKYlSnU=",
  "manifest.webmanifest": "sha256-KRMhkVL834t/kFhkcqA6oouDyC22r6AYXJ2B372xT7A=",
  "robots.txt": "sha256-Mx6pCQ2wyfb1l72YQP1bFxgw9uCzuhyyTfqR8Mla7cE=",
  "vendor/chess.js": "sha256-dsfDTw4umrB2Uhpdb+eGqczlN7sbbynTKpyZcLWyMtI=",
  "vendor/chessground.base.css": "sha256-d8v9Zfmz9k8xCguOqw407582QXLk9nj8BcEUs4WjQaY=",
  "vendor/chessground.min.js": "sha256-kVRX4aa4Sr2XeNPqUxep/Mr1n0yqeBlu+9kvWGwPDps=",
  "vendor/pieces.css": "sha256-qC445QC1UqpJBU4edlikzY32snVWibch90Qm2yAnNWk="
};
const VERSION = '3c20811e82';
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
