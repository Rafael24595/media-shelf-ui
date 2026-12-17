// The cover preview of the collection tables (ADR-0017): hovering over a title, or reaching
// its row's link with the keyboard, shows the cover's thumbnail beside it after a short
// pause. Only items listed in state.thumbs offer it, and the box opens only once the image
// has loaded, so nothing broken or empty is ever shown.

import { $, el } from '../core/dom.js';
import { previewPlace, thumbURL } from '../core/images.js';
import { coverSize } from '../core/listview.js';
import { state } from '../core/state.js';

// DELAY keeps the preview from flashing while the pointer crosses the table.
const DELAY = 300;
// SIZE is the largest the preview is shown (CSS pixels); the thumbnail has twice that.
const WIDTH = 180;
const HEIGHT = 270;
// SIZE_LINE is the height of the line with the cover's size under the picture.
const SIZE_LINE = 17;

let box: HTMLElement | null = null; // the single preview element, made on first use
let timer: ReturnType<typeof setTimeout> | undefined;
let showing = 0;   // increases on every show/hide, so a late image load is ignored

function preview(): HTMLElement {
  if (!box) {
    box = el('div', { class: 'cover-preview', role: 'img', hidden: true }, el('img', { alt: '' }), el('div', { class: 'size' }));
    document.body.append(box);
    // anything that moves the page under the box hides it
    for (const ev of ['scroll', 'resize']) window.addEventListener(ev, hidePreview, { capture: true, passive: true });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hidePreview(); });
  }
  return box;
}

export function hidePreview(): void {
  clearTimeout(timer);
  showing++;
  if (box) box.hidden = true;
}

function showPreview(anchor: HTMLElement, id: string, title: string): void {
  const version = state.thumbs?.[id];
  if (!version) return;
  const ticket = ++showing;
  const img = new Image();
  img.onload = () => {
    if (ticket !== showing || !anchor.isConnected) return;
    const scale = Math.min(1, WIDTH / img.naturalWidth, HEIGHT / img.naturalHeight);
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const b = preview();
    const shown = $<HTMLImageElement>('img', b);
    shown.src = img.src;
    shown.width = w;
    shown.height = h;
    b.setAttribute('aria-label', 'Cover of ' + title);
    // the cover's own size, not the thumbnail's (ADR-0039), on a line under it
    const size = coverSize(state.covers?.covers[id]);
    $('.size', b).textContent = size;
    const at = previewPlace(anchor.getBoundingClientRect(), w, h + (size ? SIZE_LINE : 0), window.innerWidth, window.innerHeight);
    b.style.left = `${at.left}px`;
    b.style.top = `${at.top}px`;
    b.hidden = false;
  };
  img.src = thumbURL(id, version);
}

// coverPreview makes hovering over target (or focusing it, with focus) show the cover of id.
export function coverPreview(target: HTMLElement, id: string, title: string, { hover = true, focus = false }: { hover?: boolean; focus?: boolean } = {}): void {
  const start = () => {
    hidePreview();
    timer = setTimeout(() => showPreview(target, id, title), DELAY);
  };
  if (hover) {
    target.addEventListener('mouseenter', start);
    target.addEventListener('mouseleave', hidePreview);
  }
  if (focus) {
    target.addEventListener('focus', start);
    target.addEventListener('blur', hidePreview);
  }
}
