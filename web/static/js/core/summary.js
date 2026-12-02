// Figures of the summary view (Resumen): totals per collection, open review entries by
// reason, values of a list field counted across media types, and photo counts. Pure
// calculations over the loaded data; views/home.js turns them into links and text.

import { countBy } from './dom.js';
import { columns, formatField, mediaKeys, proposedCount } from './model.js';
import { state } from './state.js';

const FORMATS_SHOWN = 6;
const GENRES_SHOWN = 10;

export function summary() {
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
export function collectionSummary(media) {
  const items = state.data[media].items;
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
export function queueSummary() {
  const open = (state.queue?.items || []).filter((e) => e.status === 'open');
  const byReason = new Map();
  for (const e of open) byReason.set(e.reason, (byReason.get(e.reason) || 0) + 1);
  const reasons = [...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count }));
  return { open: open.length, reasons };
}

// crossCount counts each value of a list field in every media type that has the field;
// values come most frequent first, and each one's media types too.
export function crossCount(field) {
  const byValue = new Map();
  for (const m of mediaKeys()) {
    if (!columns(m).some((c) => c.name === field)) continue;
    for (const [value, count] of countBy(state.data[m].items, field)) {
      if (!byValue.has(value)) byValue.set(value, []);
      byValue.get(value).push({ media: m, count });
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
export function photoSummary() {
  if (!state.photos?.configured) return null;
  const photos = state.photos.list || [];
  return {
    pending: photos.filter((p) => p.folder === 'pending').length,
    review: photos.filter((p) => p.folder === 'review').length,
  };
}
