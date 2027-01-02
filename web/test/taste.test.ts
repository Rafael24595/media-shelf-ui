import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import {
  columnsOf, decades, extremes, inColumn, liftText, mapScale, type MediaTaste, placeLabels, rowTicks, shareText, type TasteFeature,
} from '../src/core/taste.js';

const feature = (column: string, value: string, n: number, f: number, affinity: number): TasteFeature =>
  ({ column, value, n, f, rate: 0, affinity, lift: affinity / 2, evidence: [] });

// sorted as the server sends them: the most liked first
const movies: MediaTaste = {
  media: 'movie', rows: 100, favorites: 40, base_rate: 0.4, enough: true,
  features: [
    feature('tags', 'pixar', 13, 11, 1.4),
    feature('genre', 'family', 15, 11, 1.1),
    feature('decade', '1990s', 30, 16, 0.5),
    feature('actors', 'Ann', 5, 3, 0.2),
    feature('decade', '1950s', 27, 3, -1.2),
    feature('genre', 'historical', 29, 3, -1.3),
    feature('actors', 'Bob', 13, 0, -1.6),
  ],
};

describe('the taste profile (ADR-0078)', () => {
  it('lists the columns it has, in the order of the ADR', () => {
    assert.deepEqual(columnsOf(movies), ['genre', 'tags', 'actors', 'decade']);
  });
  it('picks a column, or all', () => {
    assert.deepEqual(inColumn(movies, 'genre').map((f) => f.value), ['family', 'historical']);
    assert.equal(inColumn(movies, '').length, 7);
  });
  it('gives the extremes: the most liked first, the least liked last', () => {
    const { liked, less } = extremes(movies.features, 2);
    assert.deepEqual(liked.map((f) => f.value), ['pixar', 'family']);
    assert.deepEqual(less.map((f) => f.value), ['historical', 'Bob']);
  });
  it('leaves out an average feature from both sides', () => {
    const { liked, less } = extremes([feature('genre', 'x', 5, 2, 0)], 3);
    assert.equal(liked.length + less.length, 0);
  });
  it('orders the decades oldest first, with their share', () => {
    const d = decades(movies);
    assert.deepEqual(d.map((x) => x.value), ['1950s', '1990s']);
    assert.equal(d[0]!.share, 3 / 27);
  });
  it('writes lifts and shares', () => {
    assert.equal(liftText(0.934), '+93%');
    assert.equal(liftText(-0.58), '−58%');
    assert.equal(liftText(0.001), '0%');
    assert.equal(shareText(12, 14), '12 of 14 (86%)');
    assert.equal(shareText(0, 0), '0 of 0 (0%)');
  });
  it('places the map: rows on a log scale, affinity around the middle', () => {
    const s = mapScale(movies.features);
    assert.equal(s.x(3), 0);
    assert.equal(s.x(30), 1);
    assert.ok(Math.abs(s.x(Math.sqrt(90)) - 0.5) < 1e-9, 'log scale');
    assert.equal(s.maxAffinity, 2); // 1.6 rounded up to a half
    assert.equal(s.y(0), 0.5);
    assert.equal(s.y(2), 0);
    assert.equal(s.y(-2), 1);
  });
  it('marks plain row counts on the log axis', () => {
    assert.deepEqual(rowTicks(275), [3, 10, 30, 100]);
    assert.deepEqual(rowTicks(9), [3]);
  });
  it('moves names apart that would be written over each other', () => {
    // two at one place, one close below, one far across
    const y = placeLabels([{ x: 100, y: 50 }, { x: 100, y: 50 }, { x: 110, y: 55 }, { x: 400, y: 50 }], 13, 120);
    assert.deepEqual(y, [50, 63, 76, 50]);
  });
  it('leaves names apart where they are', () => {
    assert.deepEqual(placeLabels([{ x: 0, y: 80 }, { x: 0, y: 20 }], 13, 120), [80, 20]);
  });
});
