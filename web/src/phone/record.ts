// A whole record, read only (ADR-0033): an owned item with its images, its fields in the
// sections of the item form (ADR-0032) and its copies; or a wish with its fields.

import { el } from '../core/dom.js';
import { api } from '../core/api.js';
import type { Column, ImageList, Item } from '../core/api-types.js';
import { imageThumbURL, imageURL, listThumbURL } from '../core/images.js';
import { formSections } from '../core/item.js';
import { label } from '../core/labels.js';
import { loaded, schema, wishlistFile } from '../core/model.js';
import { state } from '../core/state.js';
import { type Fragment, render } from '../core/template.js';
import { copiesShown, type CopyShown, shown, title } from './show.js';

const scales = (): Record<string, Record<string, string>> => schema().vocabularies as Record<string, Record<string, string>>;

// renderRecord draws the record of an item (media is its type) or of a wish (media 'wish');
// it answers the title to show, or null when there is no such row.
export function renderRecord(view: HTMLElement, media: string, id: string): string | null {
  const item = (media === 'wish' ? wishlistFile().items : loaded(media).items).find((i) => i.id === id);
  if (!item) return null;
  const page = render('phone/record').mount(view);
  if (media === 'wish') {
    section(page, 'Wish', 'wish', schema().wishlist.columns, item);
    page.show('copies-section', false).show('images', false);
    return title(item);
  }
  for (const s of formSections(media)) {
    if (s.title !== 'Copy') section(page, s.title, media, s.columns, item);
  }
  const copies = copiesShown(item, media, scales().condition_scale);
  const count = copies.filter((c) => !c.whole).length;
  page.text('copies-title', count > 1 ? `Copies (${count})` : 'Copy');
  for (const c of copies) page.add('copies', 'copy', (f) => {
    f.text('name', c.name).toggle('name', 'whole', Boolean(c.whole));
    f.slot('kinds').replaceChildren(...c.kinds.map((k) => el('span', { class: 'kind' }, k)));
    f.slot('sub').replaceChildren(...copySub(c));
  });
  void drawImages(page, media, id);
  return title(item);
}

function section(page: Fragment, heading: string, media: string, cols: Column[], item: Item): void {
  page.add('sections', 'section', (s) => {
    s.text('title', heading);
    for (const col of cols) s.add('fields', 'field', (f) => f.text('label', label(media, col.name)).text('value', shown(col, item[col.name], scales())));
  });
}

async function drawImages(page: Fragment, media: string, id: string): Promise<void> {
  // the cover's small thumbnail at once, kept away from home (ADR-0059); the images in its
  // place when their list comes. Away from home that list is not kept and the home address
  // may not fail but hang: the cover does not wait for it.
  const version = state.thumbs?.[id];
  if (version) page.add('images', 'image', (f) => f.attr('img', 'src', listThumbURL(id, version)));
  let list: ImageList;
  try {
    list = await api<ImageList>('GET', `/api/items/${encodeURIComponent(media)}/${encodeURIComponent(id)}/images`);
  } catch {
    return; // no images folder, or away: the cover stays
  }
  if (!list.images.length) return;
  page.clear('images');
  for (const image of list.images) {
    page.add('images', 'image', (f) => f.href('link', imageURL(media, id, image)).attr('img', 'src', image.thumbnail ? imageThumbURL(media, id, image) : imageURL(media, id, image)));
  }
}

// copySub is a copy's second line: its own title, what it is held in, its condition with a
// dot of its colour, what it misses; "No condition noted" where one is expected (ADR-0064).
function copySub(c: CopyShown): Node[] {
  const parts: Node[] = [];
  if (c.title) parts.push(el('span', { class: 'copy-title' }, c.title));
  if (c.held) parts.push(el('span', {}, c.held));
  if (c.condition) parts.push(el('span', { class: 'cond' }, el('i', { class: `dot c${c.condition}`, 'aria-hidden': 'true' }), [c.condition, c.conditionName].filter(Boolean).join(' · ')));
  else if (c.unnoted) parts.push(el('span', { class: 'unnoted' }, 'No condition noted'));
  if (c.missing.length) parts.push(el('span', { class: 'missing' }, `Missing ${c.missing.join(', ')}`));
  return parts.length ? parts : [el('span', {}, '—')];
}
