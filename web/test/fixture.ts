// Shared test data (ADR-0013): a small schema of our own, independent of the data project's,
// and resetState(), which puts the page state back as it is on load before each test.

import type { Fields, Item, Photo, Request, Schema } from '../src/core/api-types.js';
import { state, type Photos, type Requests, type State } from '../src/core/state.js';

const initial = structuredClone(state);

export function testSchema(): Schema {
  return {
    version: 'test',
    identifying_fields: [],
    core_columns: [
      { name: 'id', type: 'id' },
      { name: 'original_title', type: 'text' },
      { name: 'printed_title', type: 'text' },
      { name: 'genre', type: 'list' },
      { name: 'creator', type: 'list' },
      { name: 'formats', type: 'list', values: 'formats' },
      { name: 'consumed', type: 'boolean' },
      { name: 'missing_items', type: 'list', values: 'missing_items' },
      { name: 'tags', type: 'list' },
      { name: 'notes', type: 'text' },
      { name: 'reviewed', type: 'boolean' },
      { name: 'countries', type: 'list', values: 'countries' },
      { name: 'favorite', type: 'boolean' }, // optional: true or empty (media-shelf ADR-0028)
    ],
    media_types: {
      movie: { label: 'Movies', color: 'petrol', id_prefix: 'MOV', file: 'movies.csv', extra_columns: [{ name: 'actors', type: 'list' }], formats: ['DVD', 'Blu-ray'] },
      video_game: { label: 'Video games', color: 'ochre', id_prefix: 'VID', file: 'video_games.csv', extra_columns: [{ name: 'platform', type: 'list', values: 'platforms' }], formats: ['Physical', 'Digital'], copies_by: 'platform' },
      book: { label: 'Books', color: 'terracotta', id_prefix: 'BOO', file: 'books.csv', extra_columns: [{ name: 'isbn', type: 'isbn' }], formats: ['Paperback', 'Hardcover'] },
    },
    review_queue: { file: 'review_queue.csv', id_prefix: 'REV', columns: [], statuses: ['open', 'resolved', 'discarded'], reasons: { needs_check: 'Check the data against the copy', ambiguous: 'Several candidates' } },
    wishlist: {
      file: 'wishlist.csv', id_prefix: 'WSH', statuses: ['wanted', 'acquired', 'discarded'], priorities: ['high', 'normal', 'low'],
      columns: [
        { name: 'creator', type: 'list' },
        { name: 'formats', type: 'list', values: 'formats' },
        { name: 'platform', type: 'list', values: 'platforms' },
        { name: 'links', type: 'list', format: 'url' },
      ],
    },
    vocabularies: {
      colors: ['petrol', 'ochre', 'terracotta', 'plum', 'slate', 'olive', 'rose', 'sand'],
      platforms: ['PS2', 'Switch'],
      countries: ['ES', 'FR', 'GB', 'HK', 'JP', 'MX', 'US'],
      series_types: ['Anime'],
      missing_items: { box: ['movie', 'video_game'], manual: ['video_game'], dust_jacket: ['book'] },
    },
  };
}

// resetState restores every field of the state, then sets the schema and the given fields.
export function resetState(fields: Partial<State> = {}): void {
  for (const key of Object.keys(state)) delete (state as Partial<State>)[key as keyof State];
  Object.assign(state, structuredClone(initial), { schema: testSchema() }, fields);
}

// items builds CSV rows: each object only needs the columns a test cares about, even its id
// when the test does not look at it (so the rows are cast).
export const items = (...rows: Fields[]) => ({ version: 'v1', items: rows as Item[] });

// request builds a request file: only its status and what a test cares about are needed; the
// rest are the contract's required fields, empty.
export const request = (fields: Partial<Request> & Pick<Request, 'status'>): Request => ({
  contract: 'media-shelf-request/1', id: 'REQ-20261202-000000', kind: 'review', created: '', photos: [], entries: [], ...fields,
});

// requests is GET /api/requests as the page keeps it (state.requests), with the given requests.
export const requests = (list: Request[], fields: Partial<Requests> = {}): Requests => ({
  configured: true, notifiers: [], heartbeat_grace_seconds: 300, requests: list, list, ...fields,
});

// photo is a photo in a folder; the rest of its fields do not matter to the tests.
export const photo = (name: string, folder: string): Photo => ({ name, folder, size: 0, modified: '' });

// photos is GET /api/photos as the page keeps it (state.photos), with the given photos.
export const photos = (list: Photo[]): Photos => ({ configured: true, list, byName: new Map(list.map((p) => [p.name, p])) });
