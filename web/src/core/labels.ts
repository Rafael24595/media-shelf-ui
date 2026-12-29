// Labels of the interface. Everything is in English, the interface included (ADR-0021).

import { countryName } from './countries.js';

export const FIELD_LABELS: Record<string, string> = {
  id: 'Id', original_title: 'Original title', printed_title: 'Printed title', synopsis: 'Synopsis',
  genre: 'Genres', creator: 'Creator', formats: 'Formats', release_date: 'Release date',
  consumed: 'Consumed', condition: 'Condition', missing_items: 'Missing', rating: 'Rating', tags: 'Tags',
  notes: 'Notes', reviewed: 'Reviewed', platform: 'Platform', isbn: 'ISBN', publisher: 'Publisher',
  pages: 'Pages', series_type: 'Type', seasons: 'Seasons', actors: 'Actors', countries: 'Countries',
  edition_types: 'Edition type', favorite: 'Favourite', consumed_on: 'Consumed on', created: 'Added',
};

export const CREATOR_LABEL: Record<string, string> = {
  movie: 'Director', video_game: 'Studio', book: 'Author', technical_book: 'Author', series: 'Creator',
};

export const CONSUMED_LABEL: Record<string, string> = {
  movie: 'Watched', video_game: 'Played', book: 'Read', technical_book: 'Read', series: 'Watched',
};

export const MEDIA_LABELS: Record<string, string> = {
  movie: 'Movies', video_game: 'Video games', book: 'Books', technical_book: 'Technical books', series: 'Series',
};

export const MEDIA_SINGULAR: Record<string, string> = {
  movie: 'Movie', video_game: 'Video game', book: 'Book', technical_book: 'Technical book', series: 'Series',
};

export const REASON_LABELS: Record<string, string> = {
  unidentified: 'Unidentified', ambiguous: 'Ambiguous', box_set_contents: 'Box set contents',
  needs_check: 'Needs check', schema_gap: 'Schema gap', needs_photo: 'Needs photo',
};

export const STATUS_LABELS: Record<string, string> = { open: 'Open', resolved: 'Resolved', discarded: 'Discarded' };

export const MISSING_LABELS: Record<string, string> = {
  box: 'box', manual: 'manual', cover_art: 'cover art', disc: 'disc', extra_disc: 'extra disc',
  slipcover: 'slipcover', inserts: 'inserts', code: 'code', dust_jacket: 'dust jacket', pages: 'pages', other: 'other',
};

// EDITION_TYPE_LABELS name the kinds of edition (media-shelf ADR-0024).
export const EDITION_TYPE_LABELS: Record<string, string> = {
  collectors: "Collector's", limited: 'Limited', special: 'Special', steelbook: 'Steelbook',
  goty: 'Game of the Year', complete: 'Complete (all add-ons)', budget: 'Budget re-release', other: 'Other',
};

// valueLabel is how a value of a list column is shown: missing items, kinds of edition and
// countries by their names, anything else as it is.
export const valueLabel = (field: string, value: string): string =>
  field === 'missing_items' ? MISSING_LABELS[value] || value
    : field === 'edition_types' ? EDITION_TYPE_LABELS[value] || value
    : field === 'countries' ? countryName(value)
      : value;

// label is how a column is called: creator and consumed, and when it was, depend on the
// media type (Watched on, Played on, Read on; media-shelf ADR-0032).
export const label = (media: string | undefined, field: string): string =>
  field === 'creator' ? (media && CREATOR_LABEL[media]) || FIELD_LABELS.creator || field
    : field === 'consumed' ? (media && CONSUMED_LABEL[media]) || FIELD_LABELS.consumed || field
      : field === 'consumed_on' && media && CONSUMED_LABEL[media] ? `${CONSUMED_LABEL[media]} on`
        : FIELD_LABELS[field] || field;

// plural is a count with its noun: plural(1, 'error', 'errors') → "1 error".
export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const UNSAVED = 'This item has unsaved changes. Discard them?';

export const REQ_STATUS: Record<string, string> = { pending: 'Pending', in_progress: 'In progress', proposed: 'Proposal ready', applied: 'Applied', rejected: 'Rejected', failed: 'Failed' };

export const REQ_KIND: Record<string, string> = { catalog: 'Cataloging', review: 'Review', wish: 'Wish', other: 'Other' };

export const OP_STATUS: Record<string, string> = { ok: '', duplicate: 'Duplicate', conflict: 'Conflict', invalid: 'Invalid', applied: 'Applied', skipped: 'Skipped', not_selected: 'Not selected' };

// noThumbnail is the note on an uploaded image the system cannot reduce: it is kept and shown
// as it is, without a thumbnail (ADR-0030).
export const noThumbnail = (name: string): string =>
  `${name} is in a format the system cannot reduce (WebP): it is kept and shown as it is, without a thumbnail, so it may be slower to load`;
