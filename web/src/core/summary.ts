// Figures of the summary view (Summary): totals per collection, open review entries by
// reason, values of a list field counted across media types, and photo counts. Pure
// calculations over the loaded data; views/home.ts turns them into links and text.

import { withoutCopy } from './copies.js';
import { countBy, list } from './dom.js';
import { columns, formatField, mediaKeys, proposedCount } from './model.js';
import { state } from './state.js';

const FORMATS_SHOWN = 6;
const GENRES_SHOWN = 10;

export interface CollectionSummary {
  media: string;
  total: number;
  consumed: number;
  reviewed: number;
  incomplete: number;
  formatField: string; // the column formats counts (formatField)
  formats: { value: string; count: number }[];
}

export interface QueueSummary {
  open: number;
  reasons: { reason: string; count: number }[];
}

// CrossCount is one value of a list field across media types (crossCount).
export interface CrossCount {
  value: string;
  total: number;
  perMedia: { media: string; count: number }[];
}

export interface PhotoSummary {
  pending: number;
  review: number;
}

export interface Summary {
  total: number;
  reviewed: number;
  collections: CollectionSummary[];
  queue: QueueSummary;
  missing: CrossCount[];
  genres: CrossCount[];
  photos: PhotoSummary | null;
  proposals: number;
}

export function summary(): Summary {
  const collections = mediaKeys().map(collectionSummary);
  return {
    total: collections.reduce((s, c) => s + c.total, 0),
    reviewed: collections.reduce((s, c) => s + c.reviewed, 0),
    collections,
    queue: queueSummary(),
    missing: crossCount('missing_items'),
    genres: crossCount('genre').slice(0, GENRES_SHOWN),
    photos: photoSummary(),
    proposals: proposedCount(),
  };
}

// collectionSummary counts the items of one media type and its most frequent formats
// (see formatField).
export function collectionSummary(media: string): CollectionSummary {
  const items = state.data[media]?.items ?? [];
  const field = formatField(media);
  return {
    media,
    total: items.length,
    consumed: items.filter((i) => i.consumed === 'true').length,
    reviewed: items.filter((i) => i.reviewed === 'true').length,
    incomplete: items.filter((i) => i.missing_items).length,
    formatField: field,
    formats: countBy(items, field).slice(0, FORMATS_SHOWN).map(([value, count]) => ({ value, count })),
  };
}

// queueSummary counts the open review entries, by reason, most frequent first.
export function queueSummary(): QueueSummary {
  const open = (state.queue?.items || []).filter((e) => e.status === 'open');
  const byReason = new Map<string, number>();
  for (const e of open) byReason.set(e.reason ?? '', (byReason.get(e.reason ?? '') || 0) + 1);
  const reasons = [...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count }));
  return { open: open.length, reasons };
}

// crossCount counts each value of a list field in every media type that has the field;
// values come most frequent first, and each one's media types too.
export function crossCount(field: string): CrossCount[] {
  const byValue = new Map<string, { media: string; count: number }[]>();
  for (const m of mediaKeys()) {
    if (!columns(m).some((c) => c.name === field)) continue;
    // a missing item counts once per item, whatever its copies (media-shelf ADR-0022)
    const items = (state.data[m]?.items ?? []).map((it) =>
      field === 'missing_items' ? { ...it, [field]: [...new Set(list(it[field]).map(withoutCopy))].join('|') } : it);
    for (const [value, count] of countBy(items, field)) {
      let perMedia = byValue.get(value);
      if (!perMedia) byValue.set(value, (perMedia = []));
      perMedia.push({ media: m, count });
    }
  }
  return [...byValue.entries()]
    .map(([value, perMedia]) => ({
      value,
      total: perMedia.reduce((s, p) => s + p.count, 0),
      perMedia: perMedia.sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.total - a.total);
}

// photoSummary counts the photos waiting in each folder, or is null without a photos folder.
export function photoSummary(): PhotoSummary | null {
  if (!state.photos?.configured) return null;
  const photos = state.photos.list || [];
  return {
    pending: photos.filter((p) => p.folder === 'pending').length,
    review: photos.filter((p) => p.folder === 'review').length,
  };
}
