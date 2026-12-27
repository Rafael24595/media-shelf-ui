// The page's side of the offline copy (ADR-0058): it starts the service worker (sw.ts), hands
// it what was loaded before it was in charge, says when the copy answers, and closes what
// needs the server meanwhile. Without the authority of ADR-0057 the browser refuses the
// worker: the page says how to install it.

import { asOf, oldest, type Told } from './offline.js';
import { el } from '../core/dom.js';
import { listThumbURL } from '../core/images.js';
import { state } from '../core/state.js';

const HINT_SEEN = 'media-shelf-authority-hint';

let kept = ''; // the oldest time of the data the copy answered, '' while the server answers

// startCopy starts the worker; ready runs once the page has loaded what it needs.
export function startCopy(ready: Promise<unknown>): void {
  // an image that fails (offline, or not kept yet) leaves the outline of its kind behind,
  // not the browser's broken image
  document.addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement) e.target.hidden = true;
  }, true);
  if (!('serviceWorker' in navigator)) return authorityHint();
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<Told>) => told(e.data));
  navigator.serviceWorker.register('/js/phone/sw.js', { scope: '/', type: 'module' }).then(
    async () => {
      const reg = await navigator.serviceWorker.ready;
      await ready.catch(() => {});
      // the addresses loaded so far, the page among them: kept unless kept already
      const urls = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin));
      // and the list's every cover, small, so they are there away from home (ADR-0059)
      const thumbs = Object.entries(state.thumbs || {}).map(([id, version]) => location.origin + listThumbURL(id, version));
      reg.active?.postMessage({ keep: [location.origin + '/', ...urls], thumbs });
      void navigator.storage?.persist?.();
    },
    () => authorityHint(),
  );
}

function told(t: Told): void {
  if (t.kind === 'covers') return showCovers(t.done, t.total);
  const before = kept;
  kept = t.kind === 'copy' ? oldest(kept, t.kept || new Date().toISOString()) : '';
  if (kept !== before) showOffline();
}

export const offline = (): boolean => kept !== '';

// showOffline shows or takes away the note, and closes or opens what needs the server.
export function showOffline(root: ParentNode = document): void {
  document.body.classList.toggle('offline', offline());
  let note = document.getElementById('offline');
  if (!offline()) note?.remove();
  else {
    if (!note) {
      note = el('div', { id: 'offline', class: 'offline-note', role: 'status' });
      document.querySelector('.bar')?.after(note);
    }
    note.textContent = `Offline · as of ${asOf(kept)}`;
  }
  // sending photos: the page's only write (ADR-0033)
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type=file]')) {
    input.disabled = offline();
    const label = input.closest('label');
    label?.setAttribute('aria-disabled', String(offline()));
    if (offline()) label?.setAttribute('title', 'Sending photos needs the home network');
    else label?.removeAttribute('title');
  }
}

// showCovers says how the covers are being kept for offline, and goes once they are.
function showCovers(done: number, total: number): void {
  let line = document.getElementById('covers');
  if (done >= total) return line?.remove();
  if (!line) {
    line = el('div', { id: 'covers', class: 'covers-note', role: 'status' });
    document.querySelector('nav.tabs')?.before(line);
  }
  line.textContent = `Saving covers for offline · ${done} / ${total}`;
}

// authorityHint says, once, how to keep the page away from home.
function authorityHint(): void {
  try {
    if (localStorage.getItem(HINT_SEEN)) return;
  } catch {
    // no storage: shown each time, which is harmless
  }
  const close = el('button', { type: 'button', class: 'close', 'aria-label': 'Close' }, '×');
  const hint = el('div', { class: 'offline-note hint-note', role: 'note' },
    el('span', {}, 'To see the lists away from home, install ',
      el('a', { href: '/ca.crt', download: 'media-shelf-ca.crt' }, 'the home network authority'),
      ' as a CA certificate (Settings › search “CA certificate”), then open this page again.'),
    close);
  close.addEventListener('click', () => {
    hint.remove();
    try { localStorage.setItem(HINT_SEEN, '1'); } catch { /* shown again next time */ }
  });
  document.querySelector('.bar')?.after(hint);
}
