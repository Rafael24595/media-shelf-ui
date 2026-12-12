// Questions about the data model and the loaded data (media types, columns, vocabularies,
// finding items and their open review entries, review requests).

import type { Column, Item, Schema } from './api-types.js';
import { list } from './dom.js';
import { state, type Loaded, type Wishlist } from './state.js';

// schema is the loaded schema; asking for it before it is loaded is a bug.
export function schema(): Schema {
  if (!state.schema) throw new Error('the schema is not loaded yet');
  return state.schema;
}

// mediaType is the schema of a media type; an unknown one is a bug.
function mediaType(media: string) {
  const type = schema().media_types[media];
  if (!type) throw new Error(`unknown media type ${media}`);
  return type;
}

// loaded is the file of a media type, which must have been loaded (loadAll does at start).
export function loaded(media: string): Loaded {
  const file = state.data[media];
  if (!file) throw new Error(`${media} is not loaded`);
  return file;
}

// queueFile is the review queue, which must have been loaded (loadAll does at start).
export function queueFile(): Loaded {
  if (!state.queue) throw new Error('the review queue is not loaded');
  return state.queue;
}

// wishlistFile is the wishlist, which must have been loaded (loadAll does at start).
export function wishlistFile(): Wishlist {
  if (!state.wishlist) throw new Error('the wishlist is not loaded');
  return state.wishlist;
}

// mediaKeys lists the media types in the order the schema declares them (the API passes the
// schema through unchanged, so the order of its keys is kept).
export function mediaKeys(): string[] {
  return Object.keys(schema().media_types);
}

export function columns(media: string): Column[] {
  return [...schema().core_columns, ...mediaType(media).extra_columns];
}

// dataSignature changes when anything loaded from the API changes: file versions, photos
// and requests. Comparing it before and after reloading tells whether to draw again.
export function dataSignature(): string {
  return JSON.stringify([
    mediaKeys().map((m) => state.data[m]?.version ?? null),
    state.queue?.version ?? null,
    state.wishlist?.version ?? null,
    (state.photos?.list || []).map((p) => [p.name, p.folder]),
    // a reviewer's heartbeat changes nothing shown but the note the poll refreshes (ADR-0016)
    state.requests?.list?.map(({ heartbeat_at: _, ...r }) => r) ?? null,
  ]);
}

// copiesBy is the column whose values name a media type's copies (media-shelf ADR-0024): its
// formats, or in video games its platforms; copiesByFormats tells which.
export const copiesBy = (media: string): string => mediaType(media).copies_by || 'formats';
export const copiesByFormats = (media: string): boolean => copiesBy(media) === 'formats';

// formatField is the column that best tells the copies of a media type apart: its platform
// when it has one (video games: "Physical" says little), else its formats.
export function formatField(media: string): string {
  return columns(media).find((c) => c.values === 'platforms')?.name ?? 'formats';
}

// vocab lists the values a column of a media type can take, or null when it takes any.
export function vocab(col: Column, media: string): string[] | null {
  const v = schema().vocabularies;
  const values = (key: string): string[] => { const voc = v[key]; return Array.isArray(voc) ? voc : []; };
  switch (col.values) {
    case 'formats': return mediaType(media).formats;
    case 'platforms': return values('platforms');
    case 'series_types': return values('series_types');
    case 'missing_items':
    case 'edition_types': {
      // value -> the media types it applies to
      const applies = (v[col.values] ?? {}) as Record<string, string[]>;
      return Object.keys(applies).filter((k) => applies[k]?.includes(media));
    }
    default: return null;
  }
}

// findItem looks for a row of any media type by its id.
export function findItem(id: string): { media: string; item: Item } | null {
  for (const m of mediaKeys()) {
    const it = state.data[m]?.items.find((x) => x.id === id);
    if (it) return { media: m, item: it };
  }
  return null;
}

// openEntriesFor are the open review-queue entries related to an item.
export function openEntriesFor(id: string): Item[] {
  return (state.queue?.items || []).filter((e) => e.status === 'open' && list(e.related_ids).includes(id));
}

export const canNotify = (): boolean => !!state.requests?.configured && state.requests.notifiers.length > 0;

export const proposedCount = (): number => (state.requests?.list || []).filter((r) => r.status === 'proposed' && !r.problem).length;

// readVocab is the value of a vocabulary that was typed, by its value or the way it is shown
// and whatever its case ("ps3" is PS3, "cover art" is cover_art); null when it is none of them
// (ADR-0031).
export function readVocab(values: string[], typed: string, show: (value: string) => string = (v) => v): string | null {
  const t = typed.trim().toLowerCase();
  return values.find((v) => v.toLowerCase() === t || show(v).toLowerCase() === t) ?? null;
}

// inVocabOrder keeps the chosen values in the order of their vocabulary, as a list column
// is written, and drops those not in it.
export const inVocabOrder = (values: string[], chosen: string[]): string[] => values.filter((v) => chosen.includes(v));

