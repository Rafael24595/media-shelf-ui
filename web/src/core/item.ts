// The item form without the DOM: the starting draft, which fields to send, and whether there
// are unsaved changes. views/item.ts draws it.

import type { Column, Fields, Item } from './api-types.js';
import { columns } from './model.js';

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
