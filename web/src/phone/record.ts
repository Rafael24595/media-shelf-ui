// A whole record, read only (ADR-0033): an owned item with its images, its fields in the
// sections of the item form (ADR-0032) and its copies; or a wish with its fields.

import { api } from '../core/api.js';
import type { Column, ImageList, Item } from '../core/api-types.js';
import { imageThumbURL, imageURL, listThumbURL } from '../core/images.js';
import { formSections } from '../core/item.js';
import { label } from '../core/labels.js';
import { loaded, schema, wishlistFile } from '../core/model.js';
import { state } from '../core/state.js';
import { type Fragment, render } from '../core/template.js';
import { copiesShown, shown, title } from './show.js';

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
  for (const c of copies) page.add('copies', 'copy', (f) => f.text('formats', c.name).text('state', c.state));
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
  let list: ImageList;
  try {
    list = await api<ImageList>('GET', `/api/items/${encodeURIComponent(media)}/${encodeURIComponent(id)}/images`);
  } catch {
    // no images folder; or away from home, where the list of images is not kept: the cover's
    // small thumbnail is (ADR-0059), shown alone, as it is
    const version = state.thumbs?.[id];
    if (version) page.add('images', 'image', (f) => f.attr('img', 'src', listThumbURL(id, version)));
    return;
  }
  for (const image of list.images) {
    page.add('images', 'image', (f) => f.href('link', imageURL(media, id, image)).attr('img', 'src', image.thumbnail ? imageThumbURL(media, id, image) : imageURL(media, id, image)));
  }
}
