// Shared test data (ADR-0013): a small schema of our own, independent of the data project's,
// and resetState(), which puts the page state back as it is on load before each test.

import { state } from '../static/js/core/state.js';

const initial = structuredClone(state);

export function testSchema() {
  return {
    core_columns: [
      { name: 'id', type: 'id' },
      { name: 'original_title', type: 'text' },
      { name: 'edition_title', type: 'text' },
      { name: 'genre', type: 'list' },
      { name: 'creator', type: 'list' },
      { name: 'formats', type: 'list', values: 'formats' },
      { name: 'consumed', type: 'boolean' },
      { name: 'missing_items', type: 'list', values: 'missing_items' },
      { name: 'tags', type: 'list' },
      { name: 'notes', type: 'text' },
      { name: 'reviewed', type: 'boolean' },
    ],
    media_types: {
      movie: { file: 'movies.csv', extra_columns: [{ name: 'actors', type: 'list' }], formats: ['DVD', 'Blu-ray'] },
      video_game: { file: 'video_games.csv', extra_columns: [{ name: 'platform', type: 'list', values: 'platforms' }], formats: ['Physical', 'Digital'] },
      book: { file: 'books.csv', extra_columns: [{ name: 'isbn', type: 'isbn' }], formats: ['Paperback', 'Hardcover'] },
    },
    review_queue: { reasons: { needs_check: 'Check the data against the copy', ambiguous: 'Several candidates' } },
    vocabularies: {
      platforms: ['PS2', 'Switch'],
      series_types: ['Anime'],
      missing_items: { box: ['movie', 'video_game'], manual: ['video_game'], dust_jacket: ['book'] },
    },
  };
}

// resetState restores every field of the state, then sets the schema and the given fields.
export function resetState(fields = {}) {
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, structuredClone(initial), { schema: testSchema() }, fields);
}

// items builds CSV rows: each object only needs the columns a test cares about.
export const items = (...rows) => ({ version: 'v1', items: rows });
