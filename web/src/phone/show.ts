// The phone's page without the DOM (ADR-0033): finding titles across the collections and the
// wishlist, and how a record's values read.

import type { Column, Item } from '../core/api-types.js';
import { readCopies } from '../core/copies.js';
import { list } from '../core/dom.js';
import { valueLabel } from '../core/labels.js';

// fold is text as compared when searching: lowercase, without accents.
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// SEARCHED are the fields a search looks in.
const SEARCHED = ['id', 'original_title', 'edition_title', 'creator', 'actors'];

// browse is a collection's rows that hold every word of query in their searched fields, by
// title; all of them for an empty query.
export function browse(items: Item[], query: string): Item[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const found = words.length ? items.filter((item) => {
    const text = fold(SEARCHED.map((f) => item[f] || '').join(' '));
    return words.every((w) => text.includes(w));
  }) : [...items];
  return found.sort((a, b) => fold(title(a)).localeCompare(fold(title(b))));
}

// title is how a row is named: its title on the copy, else its original one.
export const title = (item: Item): string => item.edition_title || item.original_title || item.id;

// subtitle is the line under a row's title: its id, year, creator and formats.
export function subtitle(item: Item): string {
  const year = (item.release_date || '').slice(0, 4);
  return [item.id, year, list(item.creator).join(', '), list(item.formats).join(' · ')].filter(Boolean).join(' · ');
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
