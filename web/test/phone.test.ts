import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import type { Column, Item } from '../src/core/api-types.js';
import { copiesShown, fold, search, shown, subtitle } from '../src/phone/show.js';

const movies: Item[] = [
  { id: 'MOV-0001', original_title: 'The Bridges of Madison County', edition_title: 'Los puentes de Madison', creator: 'Clint Eastwood', release_date: '1995', formats: 'DVD|Blu-ray' },
  { id: 'MOV-0002', original_title: 'Amélie', edition_title: 'Amélie', creator: 'Jean-Pierre Jeunet', formats: 'DVD' },
];
const games: Item[] = [{ id: 'GAM-0001', original_title: 'Madison', edition_title: 'Madison', creator: 'Bloodious Games', formats: 'Physical' }];
const wishes: Item[] = [{ id: 'WSH-0001', media_type: 'movie', original_title: 'Madison Avenue', creator: '' }];

describe('search', () => {
  it('finds every word, without case or accents, across collections and wishes, by title', () => {
    const found = search('madison', { movie: movies, video_game: games }, wishes);
    assert.deepEqual(found.map((f) => f.item.id), ['MOV-0001', 'GAM-0001', 'WSH-0001']);
    assert.deepEqual(search('AMELIE', { movie: movies }, []).map((f) => f.item.id), ['MOV-0002']);
    assert.deepEqual(search('eastwood puentes', { movie: movies }, []).map((f) => f.item.id), ['MOV-0001']);
    assert.deepEqual(search('mov-0002', { movie: movies }, []).map((f) => f.item.id), ['MOV-0002']);
  });
  it('keeps to one media type, or the wishes, when asked', () => {
    assert.deepEqual(search('madison', { movie: movies, video_game: games }, wishes, 'video_game').map((f) => f.item.id), ['GAM-0001']);
    assert.deepEqual(search('madison', { movie: movies }, wishes, 'wish').map((f) => f.item.id), ['WSH-0001']);
  });
  it('finds nothing without a query', () => {
    assert.deepEqual(search('  ', { movie: movies }, wishes), []);
  });
});

describe('subtitle', () => {
  it('names the id, year, creator and formats, and says a wish is one', () => {
    assert.equal(subtitle({ media: 'movie', item: movies[0]! }), 'MOV-0001 · 1995 · Clint Eastwood · DVD · Blu-ray');
    assert.equal(subtitle({ media: 'wish', item: wishes[0]! }), 'WSH-0001 · wish · movie');
  });
});

describe('shown', () => {
  const col = (c: Partial<Column>): Column => ({ name: 'x', type: 'text', ...c });
  it('reads values as a person would', () => {
    assert.equal(shown(col({}), ''), '—');
    assert.equal(shown(col({ type: 'boolean' }), 'true'), 'Yes');
    assert.equal(shown(col({ type: 'boolean' }), 'false'), 'No');
    assert.equal(shown(col({ type: 'list', name: 'genre' }), 'romance|drama'), 'romance, drama');
    assert.equal(shown(col({ type: 'list', name: 'countries' }), 'US'), 'United States');
    assert.equal(shown(col({ type: 'integer', scale: 'condition_scale' }), '4', { condition_scale: { 4: 'Like new' } }), '4 · Like new');
    assert.equal(shown(col({ type: 'integer' }), '7'), '7');
  });
});

describe('fold', () => {
  it('drops case and accents', () => assert.equal(fold('Ñandú Élan'), 'nandu elan'));
});

describe('copiesShown', () => {
  const scale = { 3: 'Good (light wear)', 5: 'New / sealed' };
  it('shows one copy for the whole edition', () => {
    assert.deepEqual(copiesShown({ id: 'x', formats: 'DVD|Blu-ray', condition: '3', missing_items: 'slipcover' }, scale),
      [{ formats: 'DVD + Blu-ray', state: '3 · Good (light wear) · missing slipcover' }]);
  });
  it('shows each copy with its own state', () => {
    assert.deepEqual(copiesShown({ id: 'x', formats: 'DVD|Blu-ray|4K UHD', condition: 'DVD:3|Blu-ray+4K UHD:5', missing_items: 'Blu-ray+4K UHD:cover_art' }, scale), [
      { formats: 'DVD', state: '3 · Good (light wear)' },
      { formats: 'Blu-ray + 4K UHD', state: '5 · New / sealed · missing cover art' },
    ]);
    assert.deepEqual(copiesShown({ id: 'x', formats: 'DVD', condition: '', missing_items: '' }), [{ formats: 'DVD', state: 'No condition noted' }]);
  });
});
