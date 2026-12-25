import { $, app, persist, closeSheet, text, actions, quiet, pause } from './core.js';
import { syncCards } from './repertoire.js';
import { review } from './review.js';
import { puzzles } from './puzzles.js';
import { miniatures, lessons } from './library.js';
import { menu, backupText } from './menu.js';
import { ready } from './games.js';
import { todayScreen } from './session.js';
import { start } from './sync.js';

// Last line of defence: whatever breaks, there is always a way on.
function oops() {
  text('Something went wrong', 'Your progress is safe. Start the screen again, or reload the app.');
  actions(['Start again', () => { app.session = null; todayScreen(); }], ['Reload', () => location.reload()], ['Copy backup', async () => {
    const t = await backupText();
    try { await navigator.clipboard.writeText(t); $('sub').textContent = 'Copied.'; } catch { $('sub').textContent = 'Copying was blocked.'; }
  }]);
}
addEventListener('unhandledrejection', oops);
addEventListener('error', (e) => { if (e.message) oops(); });

const MODES = { today: todayScreen, openings: review, puzzles, miniatures, lessons };
for (const b of document.querySelectorAll('.modes button')) b.addEventListener('click', () => { closeSheet(); pause(); MODES[b.dataset.mode](); });
$('menuBtn').addEventListener('click', menu);
$('sheetClose').addEventListener('click', closeSheet);
// Keyboard: Escape closes, Enter or Space goes on, H gives a hint.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeSheet(); return; }
  if (!$('sheet').hidden || e.target.closest?.('button, a, input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  const first = $('actions').querySelector('button');
  if ((e.key === 'Enter' || e.key === ' ') && first?.classList.contains('strong')) { e.preventDefault(); first.click(); }
  if (e.key.toLowerCase() === 'h' && /^(Hint|Show)/.test(first?.textContent || '')) first.click();
});
// After a mouse click, give the keyboard back to the board.
document.addEventListener('click', (e) => { if (e.detail) e.target.closest?.('button')?.blur(); });
// On a computer the lists open beside the board. A click outside closes them.
document.addEventListener('pointerdown', (e) => { if (!$('sheet').hidden && !e.target.closest('#sheet')) closeSheet(); });

syncCards(app.state);
persist();
ready.finally(() => { todayScreen(); start(); });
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
