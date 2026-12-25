// What an item's page shows (views/detail.ts, ADR-0054), apart from drawing it: what goes in
// its head, its sections without the empty fields, and the carousel's count.

import type { Column, Item } from './api-types.js';
import { list } from './dom.js';
import { formSections } from './item.js';
import { valueLabel } from './labels.js';
import { copiesByFormats } from './model.js';

// HEAD are the fields the page's head shows, not its sections: what names the item, its
// year, creator, platform or formats, its synopsis, the favourite and the rating.
export const HEAD = new Set(['id', 'original_title', 'printed_title', 'synopsis', 'release_date', 'creator', 'platform', 'formats', 'favorite', 'rating']);
// COPY are shown by the copies, after the sections.
const COPY = new Set(['condition', 'missing_items', 'edition_types']);

export interface DetailSection {
  title: string;
  columns: Column[];
}

// detailSections are the form's sections (ADR-0032) but the copy, with the fields the head and
// the copies show left out, and those with no value: the page shows what is there. A section
// left with none is not shown.
export function detailSections(media: string, item: Item): DetailSection[] {
  return formSections(media)
    .filter((s) => s.title !== 'Copy')
    .map((s) => ({ title: s.title, columns: s.columns.filter((c) => !HEAD.has(c.name) && !COPY.has(c.name) && (item[c.name] ?? '') !== '') }))
    .filter((s) => s.columns.length > 0);
}

// headFacts are the line under the titles: the year and the creators.
export function headFacts(item: Item): string[] {
  return [(item.release_date || '').slice(0, 4), list(item.creator).join(', ')].filter(Boolean);
}

// headChips are the platforms and the formats, as labels; not the formats of a game, which
// name its copies and show with them (media-shelf ADR-0024).
export function headChips(media: string, item: Item): string[] {
  const formats = copiesByFormats(media) ? list(item.formats).map((f) => valueLabel('formats', f)) : [];
  return [...list(item.platform).map((p) => valueLabel('platform', p)), ...formats];
}

// carouselCount says which of the related images are in view: "4–6 of 8", "1 of 1".
export function carouselCount(first: number, inView: number, total: number): string {
  if (total <= 0) return '';
  const from = Math.min(Math.max(first, 0), total - 1) + 1;
  const to = Math.min(from + Math.max(inView, 1) - 1, total);
  return from === to ? `${from} of ${total}` : `${from}–${to} of ${total}`;
}
