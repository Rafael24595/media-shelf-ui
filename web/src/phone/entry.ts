// A review-queue entry, read only (ADR-0035): its photos, description and question, its
// fields, the rows it is related to, and, while open, buttons that send it photos without
// leaving it.

import { entryLabel } from '../core/proposals.js';
import { findItem, queueFile, schema } from '../core/model.js';
import { photoExists, photoThumbURL, photoURL } from '../core/photos.js';
import { entryPhotos } from '../core/queue.js';
import { list } from '../core/dom.js';
import { render } from '../core/template.js';
import { title } from './show.js';
import { entryValue } from './review-show.js';
import { sendChosen } from './send.js';

// fields not in the list: shown on their own (photos, description, question, related rows)
const APART = new Set(['id', 'photo', 'description', 'question', 'related_ids']);

// renderEntry draws an entry; it answers its id for the title, or null when there is none.
export function renderEntry(view: HTMLElement, id: string): string | null {
  const e = queueFile().items.find((x) => x.id === id);
  if (!e) return null;
  const page = render('phone/entry').mount(view);
  const drawImages = () => {
    page.clear('images');
    for (const name of entryPhotos(e).filter(photoExists)) { // a photo listed may be gone from the folders
      page.add('images', 'image', (f) => f.href('link', photoURL(name)).attr('img', 'src', photoThumbURL(name)));
    }
  };
  drawImages();
  page.text('description', e.description || '').show('description-part', Boolean(e.description))
    .text('question', e.question || '').show('question-part', Boolean(e.question));
  for (const col of schema().review_queue.columns) {
    if (APART.has(col.name)) continue;
    const value = col.type === 'list' ? list(e[col.name]).join(', ') : e[col.name] || '';
    if (!value && col.name !== 'status') continue;
    page.add('fields', 'field', (f) => f.text('label', entryLabel(col.name)).text('value', entryValue(col.name, value)));
  }
  const related = list(e.related_ids);
  for (const rid of related) {
    const found = findItem(rid);
    page.add('related', 'item', (f) => {
      f.text('link', found ? `${rid} · ${title(found.item)}` : `${rid} (not in the data)`);
      if (found) f.href('link', `/item/${encodeURIComponent(found.media)}/${encodeURIComponent(rid)}`);
    });
  }
  page.show('related-part', related.length > 0);
  if (e.status === 'open') {
    // the photos sent are in the photos reloaded: they show with the entry's own
    for (const input of ['camera', 'gallery']) sendChosen(page.slot<HTMLInputElement>(input), 'review', () => e.id, drawImages);
  } else {
    page.show('send', false);
  }
  return e.id;
}
