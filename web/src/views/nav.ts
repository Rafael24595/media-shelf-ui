// The navigation bar (collections with counts, wishlist, queue, photos, proposals). The links
// that do not fit in the bar go to the menu of a More button at its end (ADR-0025). Rules part
// the summary, what is owned or wanted, and the tools that feed it (ADR-0052, ADR-0067): the
// link a part starts with has the class parted.

import { $, el } from '../core/dom.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { canNotify, mediaKeys, proposedCount, schema } from '../core/model.js';
import { fitLinks } from '../core/navfit.js';
import { state } from '../core/state.js';
import { listHref } from '../core/urls.js';

// links are the bar's links in order, wherever they are now (the bar or the More menu)
let links: HTMLAnchorElement[] = [];
// current is the key of the entry shown as current, to draw the bar again on the same page
let current = '';
// the tab's own title, before the count of proposals is put in front of it
const TITLE = document.title;

// renderNav draws the bar; active is the key of the entry shown as current. The tab's title
// starts with the count of proposals waiting for the owner, to see it from another tab.
export function renderNav(active: string): void {
  current = active;
  links = [];
  const link = (href: string, text: string, key: string, count?: number, group = '') =>
    el('a', { href, class: [active === key ? 'active' : '', group].filter(Boolean).join(' ') }, text, count !== undefined ? el('span', { class: 'count' }, count) : null);
  links.push(link('/', 'Summary', 'home'));
  mediaKeys().forEach((m, i) => {
    links.push(link(listHref(m), MEDIA_LABELS[m] || schema().media_types[m]?.label || m, m, state.data[m]?.items.length, i === 0 ? 'parted' : ''));
  });
  const wanted = (state.wishlist?.items || []).filter((w) => w.status === 'wanted').length;
  links.push(link('/wishlist', 'Wishlist', 'wishlist', wanted));
  const open = (state.queue?.items || []).filter((e) => e.status === 'open').length;
  links.push(link('/queue', 'Review queue', 'queue', open, 'parted'));
  if (state.photos?.configured) {
    links.push(link('/photos', 'Photos', 'photos', state.photos.list.filter((p) => p.folder === 'pending').length));
  }
  if (state.requests?.configured && (state.requests.list.length || canNotify())) {
    links.push(link('/proposals', 'Proposals', 'proposals', proposedCount()));
  }
  document.title = proposedCount() ? `(${proposedCount()}) ${TITLE}` : TITLE;
  closeMenu();
  layoutNav();
}

// refreshNav draws the bar again for the page shown, after its counts changed.
export const refreshNav = (): void => renderNav(current);

// layoutNav puts every link back in the bar, measures them and moves those that do not fit to
// the More menu. It runs when the bar is drawn and whenever its width or the theme changes.
function layoutNav(): void {
  const nav = $('#nav');
  const more = $<HTMLButtonElement>('#nav-more');
  const menu = $('#nav-menu');
  menu.replaceChildren();
  more.hidden = true;
  nav.replaceChildren(...links, more, menu);
  // with its margin: the room left for the rules before the parts
  const widths = links.map((a) => a.getBoundingClientRect().width + (parseFloat(getComputedStyle(a).marginLeft) || 0));
  more.hidden = false;
  const fit = fitLinks(widths, nav.clientWidth, more.getBoundingClientRect().width, parseFloat(getComputedStyle(nav).columnGap) || 0);
  const rest = links.slice(fit);
  menu.replaceChildren(...rest);
  more.hidden = rest.length === 0;
  more.classList.toggle('active', rest.some((a) => a.classList.contains('active')));
  if (!rest.length) closeMenu();
}

function openMenu(): void {
  const more = $('#nav-more');
  const menu = $('#nav-menu');
  // below the button, its right edge on the button's (the menu is placed in the top bar)
  const bar = $('.topbar').getBoundingClientRect();
  const button = more.getBoundingClientRect();
  menu.style.top = `${button.bottom - bar.top + 4}px`;
  menu.style.right = `${bar.right - button.right}px`;
  menu.hidden = false;
  more.setAttribute('aria-expanded', 'true');
}

function closeMenu(): void {
  $('#nav-menu').hidden = true;
  $('#nav-more').setAttribute('aria-expanded', 'false');
}

// startNav makes the More button and follows the bar's width and the theme (fonts and paddings
// change the links' widths). Called once, before the first view.
export function startNav(): void {
  const nav = $('#nav');
  const menu = el('div', { id: 'nav-menu', class: 'nav-menu', hidden: true });
  const more = el('button', {
    id: 'nav-more', class: 'more', type: 'button', hidden: true, 'aria-expanded': 'false', 'aria-controls': 'nav-menu',
    onclick: () => (menu.hidden ? openMenu() : closeMenu()),
  }, 'More');
  nav.append(more, menu);
  new ResizeObserver(() => layoutNav()).observe(nav);
  new MutationObserver(() => layoutNav()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  void document.fonts?.ready.then(() => layoutNav());
  document.addEventListener('click', (e) => {
    const t = e.target as Node;
    if (!menu.hidden && !menu.contains(t) && !more.contains(t)) closeMenu();
  });
  menu.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) closeMenu(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || menu.hidden) return;
    const inside = menu.contains(document.activeElement);
    closeMenu();
    if (inside) more.focus();
  });
}
