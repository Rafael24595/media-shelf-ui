// The phone's page without the DOM (ADR-0033): finding titles across the collections and the
// wishlist, and how a record's values read.

import type { Column, Item } from '../core/api-types.js';
import { readCopies } from '../core/copies.js';
import { list } from '../core/dom.js';
import { MEDIA_SINGULAR, valueLabel } from '../core/labels.js';

// fold is text as compared when searching: lowercase, without accents.
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// SEARCHED are the fields a search looks in.
const SEARCHED = ['id', 'original_title', 'edition_title', 'creator', 'actors'];

// Found is a row a search found: an owned item (media is its type) or a wish (media 'wish').
export interface Found {
  media: string;
  item: Item;
}

// search finds the rows whose searched fields hold every word of query, in the collections
// (by media type) and in the wishlist, ordered by title. only limits it to one media type or
// to 'wish'; an empty query finds nothing.
export function search(query: string, collections: Record<string, Item[]>, wishes: Item[], only = ''): Found[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const sources: [string, Item[]][] = [...Object.entries(collections), ['wish', wishes]];
  const found: Found[] = [];
  for (const [media, items] of sources) {
    if (only && only !== media) continue;
    for (const item of items) {
      const text = fold(SEARCHED.map((f) => item[f] || '').join(' '));
      if (words.every((w) => text.includes(w))) found.push({ media, item });
    }
  }
  return found.sort((a, b) => title(a.item).localeCompare(title(b.item)));
}

// title is how a row is named: its title on the copy, else its original one.
export const title = (item: Item): string => item.edition_title || item.original_title || item.id;

// subtitle is the line under a found row's title: its id, year, creator and formats.
export function subtitle(found: Found): string {
  const { item } = found;
  const year = (item.release_date || '').slice(0, 4);
  const kind = found.media === 'wish' ? `wish · ${(MEDIA_SINGULAR[item.media_type || ''] || item.media_type || '').toLowerCase()}` : '';
  return [item.id, kind, year, list(item.creator).join(', '), list(item.formats).join(' · ')].filter(Boolean).join(' · ');
}

// shown is how a value reads on the record: lists with their labels, booleans as Yes or No,
// a value of a scale with its meaning, nothing as a dash.
export function shown(col: Column, value: string | undefined, scales: Record<string, Record<string, string>> = {}): string {
  const v = value ?? '';
  if (v === '') return '—';
  if (col.type === 'boolean') return v === 'true' ? 'Yes' : 'No';
  if (col.type === 'list') return list(v).map((x) => valueLabel(col.name, x)).join(', ');
  const scale = col.scale ? scales[col.scale] : undefined;
  if (scale?.[v]) return `${v} · ${scale[v]}`;
  return v;
}

// CopyShown is a copy as the record lists it: its formats and its state.
export interface CopyShown {
  formats: string;
  state: string;
}

// copiesShown are a row's copies (media-shelf ADR-0022) with their condition, as the scale
// names it, and their missing items.
export function copiesShown(item: Item, scale: Record<string, string> = {}): CopyShown[] {
  return readCopies(list(item.formats), item.condition, item.missing_items).map((c) => ({
    formats: c.formats.join(' + ') || '—',
    state: [
      c.condition ? `${c.condition} · ${scale[c.condition] || ''}`.replace(/ · $/, '') : 'No condition noted',
      ...(c.missing.length ? [`missing ${c.missing.map((m) => valueLabel('missing_items', m)).join(', ')}`] : []),
    ].join(' · '),
  }));
}
