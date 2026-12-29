// The item form without the DOM: the starting draft, which fields to send, whether there are
// unsaved changes and the sections the fields go in. views/item.ts draws it.

import type { Column, Fields, Item } from './api-types.js';
import { columns, copiesByFormats } from './model.js';

// itemDraft is what the form edits: a copy of the item, or a new one (not consumed, not
// reviewed) with the given initial values.
export function itemDraft(original: Item | null | undefined, prefill: Fields = {}): Fields {
  return original ? { ...original } : { consumed: 'false', reviewed: 'false', ...prefill };
}

// changedItemFields are the fields to send, trimmed: every field of a new item, only those
// that differ for an existing one. The id is never sent: the server assigns it.
export function changedItemFields(media: string, draft: Fields, original: Item | null | undefined): Fields {
  const fields: Fields = {};
  for (const col of columns(media)) {
    if (col.name === 'id') continue;
    const value = (draft[col.name] || '').trim();
    if (!original || (original[col.name] || '') !== value) fields[col.name] = value;
  }
  return fields;
}

// hasChanges tells whether the draft differs from where it started (ignoring spaces around).
export const hasChanges = (media: string, draft: Fields, initial: Fields): boolean =>
  columns(media).some((c) => (draft[c.name] || '').trim() !== (initial[c.name] || '').trim());

// showsRequired tells whether a column is marked as required: booleans always have a value
// and the id is assigned by the server.
export const showsRequired = (col: Column): boolean => Boolean(col.required) && col.type !== 'boolean' && col.type !== 'id';

// FormSection is a heading of the item form and the columns shown under it.
export interface FormSection { title: string; columns: Column[] }

// The item form goes in sections (ADR-0032): the edition in hand, what the work is, what is
// personal and the state of the copy. Content takes every column not named here, so a new
// column of the schema shows up in the form without changing this list.
// when it was added goes by its id, and when it was consumed by whether it was (ADR-0063)
const EDITION = ['id', 'created', 'original_title', 'formats', 'platform', 'isbn', 'publisher'];
const PERSONAL = ['consumed', 'consumed_on', 'rating', 'favorite', 'tags', 'notes', 'reviewed'];
// the printed title is each copy's (media-shelf ADR-0030, ADR-0031)
const COPY = ['printed_title', 'condition', 'missing_items', 'edition_types'];

// formSections are the sections of a media type's form, in the order shown, without the
// empty ones; the columns keep the schema's order inside each, but for the personal ones,
// which follow PERSONAL: the favourite, last in the schema (media-shelf ADR-0028), goes by
// the rating.
export function formSections(media: string): FormSection[] {
  const cols = columns(media);
  // where formats do not name the copies (video games), each copy says its own (media-shelf ADR-0024)
  const edition = copiesByFormats(media) ? EDITION : EDITION.filter((n) => n !== 'formats');
  const copy = copiesByFormats(media) ? COPY : [...COPY, 'formats'];
  const named = new Set([...edition, ...PERSONAL, ...copy]);
  const sections: FormSection[] = [
    // what the item is and is owned in; 'edition' is left to the kinds of edition of a copy
    // in EDITION's order: when it was added, last in the schema, goes by the id
    { title: 'Item', columns: cols.filter((c) => edition.includes(c.name)).sort((a, b) => edition.indexOf(a.name) - edition.indexOf(b.name)) },
    { title: 'Content', columns: cols.filter((c) => !named.has(c.name)) },
    { title: 'Personal', columns: cols.filter((c) => PERSONAL.includes(c.name)).sort((a, b) => PERSONAL.indexOf(a.name) - PERSONAL.indexOf(b.name)) },
    { title: 'Copy', columns: cols.filter((c) => copy.includes(c.name)) },
  ];
  return sections.filter((s) => s.columns.length > 0);
}
