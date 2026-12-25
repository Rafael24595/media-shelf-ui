// The title a row is shown and sorted by, and the titles it is found by (media-shelf ADR-0030):
// its printed_title when every copy carries the same, else its original_title, the one
// title its copies share; a search looks in the original and in every copy's (printedTitles).

import type { Item } from './api-types.js';
import { copyTitles, sharedTitle } from './copies.js';
import { list } from './dom.js';
import { copiesBy, mediaKeys, schema } from './model.js';

// mediaOfId is the media type whose ids an item's has, or '' when no schema is loaded.
function mediaOfId(id: string): string {
  try {
    return mediaKeys().find((m) => id.startsWith(`${schema().media_types[m]?.id_prefix ?? '?'}-`)) ?? '';
  } catch {
    return '';
  }
}

// unitsOf are the values an item's copies are made of: its formats, or a game's platforms.
function unitsOf(item: Item, media?: string): string[] {
  const m = media || mediaOfId(item.id);
  return m ? list(item[copiesBy(m)]) : [];
}

// shownTitle is how a row is named and sorted: its title when the copies share it, else its
// original title; the id when it has neither.
export function shownTitle(item: Item, media?: string): string {
  return sharedTitle(item.printed_title, unitsOf(item, media)) || item.original_title || item.id;
}

// differentTitles tells whether a row's copies carry different titles.
export function differentTitles(item: Item, media?: string): boolean {
  return !sharedTitle(item.printed_title, unitsOf(item, media)) && Boolean(item.printed_title);
}

// printedTitles are the titles printed on a row's copies, without their prefixes, each once.
export const printedTitles = (item: Item, media?: string): string[] => copyTitles(item.printed_title, unitsOf(item, media));

// titleBelow is the line under a row's title: its original title when it is shown by another,
// or the titles of its copies when they differ and it is shown by its original.
export function titleBelow(item: Item, media?: string): string {
  if (differentTitles(item, media)) return printedTitles(item, media).join(' · ');
  return item.original_title && item.original_title !== shownTitle(item, media) ? item.original_title : '';
}
