// An item's page, read only (/movies/MOV-0117/view, ADR-0054): its cover and a carousel of its
// other images, what names it, its synopsis, its other fields in the sections of the form
// (ADR-0032) and its copies; the previous and next items of its list; Edit opens the form in
// the drawer, over the page. What it shows is worked out in core/detail.ts.

import { openLightbox } from '../components/photos.js';
import { api } from '../core/api.js';
import type { ImageList, Item } from '../core/api-types.js';
import { carouselCount, detailSections, headChips, headFacts } from '../core/detail.js';
import { $, el, list } from '../core/dom.js';
import { imageThumbURL, imageURL } from '../core/images.js';
import { label, MEDIA_LABELS, MEDIA_SINGULAR, valueLabel } from '../core/labels.js';
import { filtered } from '../core/listview.js';
import { columns, loaded, schema } from '../core/model.js';
import type { Shown } from '../core/photos.js';
import { state } from '../core/state.js';
import { type Fragment, render } from '../core/template.js';
import { titleBelow } from '../core/titles.js';
import { detailHref, listHref, navigate, route } from '../core/urls.js';
import { copiesShown, copyName, copyState, shown, title } from '../phone/show.js';
import { openItem } from './item.js';

const scales = (): Record<string, Record<string, string>> => schema().vocabularies as Record<string, Record<string, string>>;

// keys moves to the previous or next item with ← and →, while the page is shown and nothing
// else has the keys (a field, the drawer, the viewer)
let keys: ((e: KeyboardEvent) => void) | null = null;

export function renderDetail(media: string, id: string): void {
  const view = $('#view');
  const item = loaded(media).items.find((i) => i.id === id);
  if (!item) {
    view.append(el('h1', {}, `${id} is not in ${MEDIA_LABELS[media] ?? media}`),
      el('div', { class: 'empty' }, el('a', { href: listHref(media) }, `Go to ${MEDIA_LABELS[media] ?? media}`)));
    return;
  }
  const page = render('views/detail').mount(view);
  drawNav(page, media, id);
  drawHead(page, media, item);
  for (const s of detailSections(media, item)) {
    page.add('sections', 'section', (sec) => {
      sec.text('title', s.title);
      for (const col of s.columns) {
        sec.add('fields', 'field', (f) => {
          f.text('label', label(media, col.name));
          const v = item[col.name] ?? '';
          if (col.type === 'list') f.slot('value').append(...list(v).map((x) => el('span', { class: 'chip' }, valueLabel(col.name, x))));
          else f.text('value', shown(col, v, scales()));
        });
      }
    });
  }
  const copies = copiesShown(item, media, scales().condition_scale);
  const count = copies.filter((c) => !c.whole).length;
  page.add('sections', 'section', (s) => {
    s.text('title', count > 1 ? `Copies (${count})` : 'Copy');
    for (const c of copies) s.add('fields', 'field', (f) => f.text('label', copyName(c)).text('value', copyState(c)));
  });
  void drawImages(page, media, id);
}

function drawNav(page: Fragment, media: string, id: string): void {
  const rows = filtered(media); // the list as last shown: its filters and order
  const at = rows.findIndex((r) => r.id === id);
  const prev = at > 0 ? rows[at - 1] : undefined;
  const next = at >= 0 && at < rows.length - 1 ? rows[at + 1] : undefined;
  page.text('back', `← ${MEDIA_LABELS[media] ?? media}`).href('back', listHref(media))
    .text('position', at >= 0 ? `${at + 1} of ${rows.length}` : '')
    .on('edit', 'click', () => edit(page, media, id));
  step(page, 'prev', media, prev);
  step(page, 'next', media, next);
  if (keys) document.removeEventListener('keydown', keys);
  const back = page.slot('back');
  keys = (e: KeyboardEvent) => {
    if (!back.isConnected) { document.removeEventListener('keydown', keys!); keys = null; return; }
    const t = e.target as Element | null;
    if (e.altKey || e.ctrlKey || e.metaKey || !$('#drawer').hidden || document.querySelector('.lightbox:not([hidden])') || t?.closest('input, textarea, select, [contenteditable]')) return;
    const to = e.key === 'ArrowLeft' ? prev : e.key === 'ArrowRight' ? next : undefined;
    if (to) { e.preventDefault(); navigate(detailHref(media, to.id)); }
  };
  document.addEventListener('keydown', keys);
}

// step is a button, not a link, so each theme draws it as its Edit button
function step(page: Fragment, slot: 'prev' | 'next', media: string, item: Item | undefined): void {
  if (!item) { page.prop(slot, 'disabled', true); return; }
  page.attr(slot, 'title', `${title(item)} (${slot === 'prev' ? '←' : '→'})`).on(slot, 'click', () => navigate(detailHref(media, item.id)));
}

// edit opens the form over the page; once it closes, the page is drawn again with what was
// saved, its images included, unless saving already drew it
function edit(page: Fragment, media: string, id: string): void {
  openItem(media, id);
  const drawer = $('#drawer');
  const shown = page.slot('back');
  const watch = new MutationObserver(() => {
    if (!drawer.hidden) return;
    watch.disconnect();
    if (!shown.isConnected) return;
    state.stale = true;
    route();
  });
  watch.observe(drawer, { attributes: true, attributeFilter: ['hidden'] });
}

function drawHead(page: Fragment, media: string, item: Item): void {
  const missing = list(item.missing_items).map((x) => valueLabel('missing_items', x)).join(', ');
  page.text('heading', `${MEDIA_SINGULAR[media] ?? media} · ${item.id}`).text('title', title(item)).prop('fav', 'hidden', item.favorite !== 'true')
    .prop('missing', 'hidden', !missing).attr('missing', 'title', `Missing: ${missing}`).attr('missing', 'aria-label', `Missing: ${missing}`)
    // the original title, or the copies' own when the item goes by its original (ADR-0030)
    .text('original', titleBelow(item, media))
    // the synopsis is the heart of the page: without one, it says so
    .text('synopsis', item.synopsis || 'No synopsis yet.').toggle('synopsis', 'none', !item.synopsis);
  for (const f of headFacts(item)) page.add('facts', 'fact', (x) => x.text('text', f));
  for (const c of headChips(media, item)) page.add('chips', 'chip', (x) => x.text('text', c));
  const rating = columns(media).find((c) => c.name === 'rating');
  page.text('rating', rating && item.rating ? `${label(media, 'rating')} ${shown(rating, item.rating, scales())}` : '').show('rating', Boolean(rating && item.rating));
}

async function drawImages(page: Fragment, media: string, id: string): Promise<void> {
  let images: ImageList['images'];
  try {
    images = (await api<ImageList>('GET', `/api/items/${encodeURIComponent(media)}/${encodeURIComponent(id)}/images`)).images;
  } catch {
    images = []; // no images folder, or none: the page stands without them
  }
  if (!page.slot('back').isConnected) return;
  // the viewer goes through them all, the cover first
  const all = [...images.filter((i) => i.cover), ...images.filter((i) => !i.cover)];
  const byName = new Map(all.map((im) => [im.name, im]));
  const shownOf = (name: string): Shown => {
    const im = byName.get(name) ?? { name };
    const lowBelow = 'cover' in im && im.cover ? state.covers?.low_below : undefined;
    return { thumb: imageThumbURL(media, id, im), full: imageURL(media, id, im), ...(lowBelow ? { lowBelow } : {}) };
  };
  const look = (name: string) => openLightbox(all.map((x) => x.name), all.findIndex((x) => x.name === name), shownOf);
  const cover = all[0]?.cover ? all[0] : undefined;
  page.toggle('cover-box', 'pending', false);
  // no cover: the outline of its kind, as in the grid (ADR-0049)
  if (!cover) page.attr('cover-box', 'data-media', media).prop('cover-box', 'disabled', true).attr('cover-box', 'title', 'No cover');
  else page.attr('cover', 'src', imageURL(media, id, cover)).prop('cover', 'hidden', false).attr('cover-box', 'title', 'View the images').on('cover-box', 'click', () => look(cover.name));
  const related = all.filter((i) => !i.cover);
  page.text('images-title', `Images (${related.length})`).prop('images-title', 'hidden', !related.length).prop('carousel', 'hidden', !related.length);
  for (const image of related) {
    page.add('strip', 'image', (f) => f.attr('link', 'title', image.name).attr('link', 'aria-label', `View ${image.name}`).on('link', 'click', () => look(image.name))
      .attr('img', 'src', image.thumbnail ? imageThumbURL(media, id, image) : imageURL(media, id, image)));
  }
  if (related.length) carousel(page, related.length);
}

// carousel keeps the related images in one row that scrolls (ADR-0054); the arrows move it by
// what is in view and show only while there is more that way, and the count says which are in
// view
function carousel(page: Fragment, total: number): void {
  const strip = page.slot('strip');
  const left = page.slot<HTMLButtonElement>('left');
  const right = page.slot<HTMLButtonElement>('right');
  const update = () => {
    const first = strip.firstElementChild as HTMLElement | null;
    const step = first ? first.getBoundingClientRect().width + parseFloat(getComputedStyle(strip).columnGap || '0') : 1;
    const inView = Math.max(1, Math.round((strip.clientWidth + parseFloat(getComputedStyle(strip).columnGap || '0')) / step));
    left.hidden = strip.scrollLeft <= 1;
    right.hidden = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1;
    page.text('count', total > inView ? carouselCount(Math.round(strip.scrollLeft / step), inView, total) : '');
  };
  left.addEventListener('click', () => strip.scrollBy({ left: -strip.clientWidth, behavior: 'smooth' }));
  right.addEventListener('click', () => strip.scrollBy({ left: strip.clientWidth, behavior: 'smooth' }));
  strip.addEventListener('scroll', update, { passive: true });
  requestAnimationFrame(update);
}
