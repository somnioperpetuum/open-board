import { $, app, persist, closeSheet, text, actions, quiet } from './core.js';
import { syncCards } from './repertoire.js';
import { review } from './review.js';
import { puzzles } from './puzzles.js';
import { miniatures, lessons } from './library.js';
import { menu, backupText } from './menu.js';
import { ready } from './games.js';

// Last line of defence: whatever breaks, there is always a way on.
function oops() {
  text('Something went wrong', 'Your progress is safe. Start the screen again, or reload the app.');
  actions(['Start again', review], ['Reload', () => location.reload()], ['Copy backup', async () => {
    const t = await backupText();
    try { await navigator.clipboard.writeText(t); $('sub').textContent = 'Copied.'; } catch { $('sub').textContent = 'Copying was blocked.'; }
  }]);
}
addEventListener('unhandledrejection', oops);
addEventListener('error', (e) => { if (e.message) oops(); });

const MODES = { review, puzzles, miniatures, lessons };
for (const b of document.querySelectorAll('.modes button')) b.addEventListener('click', () => MODES[b.dataset.mode]());
$('menuBtn').addEventListener('click', menu);
$('sheetClose').addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

syncCards(app.state);
persist();
ready.finally(review);
navigator.storage?.persist?.().catch(() => {});

// A new version waits until you choose to load it, so files of two versions never mix.
navigator.serviceWorker?.register('sw.js').then((reg) => {
  const offer = () => {
    if (!reg.waiting || !navigator.serviceWorker.controller || $('update')) return;
    const b = quiet('Update', () => reg.waiting?.postMessage('activate'));
    b.id = 'update';
    $('menuBtn').before(b);
  };
  offer();
  reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer));
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
}).catch(() => {});
