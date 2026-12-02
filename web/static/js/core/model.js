// Questions about the data model and the loaded data (media types, columns, vocabularies,
// finding items and their open review entries, review requests).

import { list } from './dom.js';
import { state } from './state.js';

// mediaKeys lists the media types in the order the schema declares them (the API passes the
// schema through unchanged, so the order of its keys is kept).
export function mediaKeys() {
  return Object.keys(state.schema.media_types);
}

export function columns(media) {
  return [...state.schema.core_columns, ...state.schema.media_types[media].extra_columns];
}

// dataSignature changes when anything loaded from the API changes: file versions, photos
// and requests. Comparing it before and after reloading tells whether to draw again.
export function dataSignature() {
  return JSON.stringify([
    mediaKeys().map((m) => state.data[m]?.version ?? null),
    state.queue?.version ?? null,
    (state.photos?.list || []).map((p) => [p.name, p.folder]),
    // a reviewer's heartbeat changes nothing shown but the note the poll refreshes (ADR-0016)
    state.requests?.list?.map(({ heartbeat_at: _, ...r }) => r) ?? null,
  ]);
}

// formatField is the column that best tells the copies of a media type apart: its platform
// when it has one (video games: "Physical" says little), else its formats.
export function formatField(media) {
  return columns(media).find((c) => c.values === 'platforms')?.name ?? 'formats';
}

export function vocab(col, media) {
  const v = state.schema.vocabularies;
  switch (col.values) {
    case 'formats': return state.schema.media_types[media].formats;
    case 'platforms': return v.platforms;
    case 'series_types': return v.series_types;
    case 'missing_items':
      return Object.keys(v.missing_items).filter((k) => v.missing_items[k].includes(media));
    default: return null;
  }
}

export function findItem(id) {
  for (const m of mediaKeys()) {
    const it = state.data[m]?.items.find((x) => x.id === id);
    if (it) return { media: m, item: it };
  }
  return null;
}

export function openEntriesFor(id) {
  return (state.queue?.items || []).filter((e) => e.status === 'open' && list(e.related_ids).includes(id));
}

export const canNotify = () => state.requests?.configured && state.requests.notifiers.length > 0;

export const proposedCount = () => (state.requests?.list || []).filter((r) => r.status === 'proposed' && !r.problem).length;
