import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { collectionSummary, crossCount, photoSummary, queueSummary, summary } from '../src/core/summary.js';
import { items, photo, photos, resetState } from './fixture.js';

const data = () => ({
  movie: items(
    { id: 'MOV-0001', genre: 'Drama', formats: 'DVD', consumed: 'true', reviewed: 'true', missing_items: 'box' },
    { id: 'MOV-0002', genre: 'Drama|Comedy', formats: 'DVD|Blu-ray', consumed: 'false', reviewed: 'false', missing_items: '' },
  ),
  video_game: items(
    { id: 'VID-0001', genre: 'Comedy', formats: 'Physical', platform: 'PS2', consumed: 'true', reviewed: 'false', missing_items: 'box|manual' },
  ),
  book: items(),
});

beforeEach(() => resetState({ data: data() }));

describe('collectionSummary', () => {
  it('counts the items of a media type', () => {
    const c = collectionSummary('movie');
    assert.deepEqual(
      { total: c.total, consumed: c.consumed, reviewed: c.reviewed, incomplete: c.incomplete },
      { total: 2, consumed: 1, reviewed: 1, incomplete: 1 },
    );
  });
  it('counts formats, most frequent first', () => {
    const c = collectionSummary('movie');
    assert.equal(c.formatField, 'formats');
    assert.deepEqual(c.formats, [{ value: 'DVD', count: 2 }, { value: 'Blu-ray', count: 1 }]);
  });
  it('counts platforms instead of formats for video games', () => {
    const c = collectionSummary('video_game');
    assert.equal(c.formatField, 'platform');
    assert.deepEqual(c.formats, [{ value: 'PS2', count: 1 }]);
  });
  it('shows at most six formats', () => {
    const rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((f) => ({ formats: f }));
    resetState({ data: { ...data(), book: items(...rows) } });
    assert.equal(collectionSummary('book').formats.length, 6);
  });
  it('gives zeros for an empty collection', () => {
    const c = collectionSummary('book');
    assert.deepEqual([c.total, c.consumed, c.reviewed, c.incomplete, c.formats.length], [0, 0, 0, 0, 0]);
  });
});

describe('queueSummary', () => {
  it('counts open entries by reason, most frequent first', () => {
    resetState({
      queue: items(
        { status: 'open', reason: 'missing_data' },
        { status: 'open', reason: 'duplicate' },
        { status: 'resolved', reason: 'missing_data' },
        { status: 'open', reason: 'duplicate' },
      ),
    });
    assert.deepEqual(queueSummary(), {
      open: 3,
      reasons: [{ reason: 'duplicate', count: 2 }, { reason: 'missing_data', count: 1 }],
    });
  });
  it('is empty before the queue is loaded', () => assert.deepEqual(queueSummary(), { open: 0, reasons: [] }));
});

describe('crossCount', () => {
  it('counts each value across media types, most frequent first', () => {
    assert.deepEqual(crossCount('genre'), [
      { value: 'Drama', total: 2, perMedia: [{ media: 'movie', count: 2 }] },
      { value: 'Comedy', total: 2, perMedia: [{ media: 'movie', count: 1 }, { media: 'video_game', count: 1 }] },
    ]);
  });
  it('orders the media types of a value by their count', () => {
    resetState({
      data: {
        ...data(),
        book: items({ genre: 'Comedy' }, { genre: 'Comedy' }),
      },
    });
    assert.deepEqual(crossCount('genre').find((v) => v.value === 'Comedy')!.perMedia.map((p) => p.media), ['book', 'movie', 'video_game']);
  });
  it('counts a missing item once per item, whatever its copies (media-shelf ADR-0022)', () => {
    resetState({ data: { ...data(), movie: items({ formats: 'DVD|Blu-ray', missing_items: 'DVD:box|Blu-ray:box|Blu-ray:slipcover' }) } });
    const counts = Object.fromEntries(crossCount('missing_items').map((v) => [v.value, v.total]));
    assert.deepEqual(counts, { box: 2, manual: 1, slipcover: 1 });
  });
  it('only looks at media types that have the field', () => {
    // platform is an extra column of video games only; a stray value elsewhere is ignored
    resetState({ data: { ...data(), movie: items({ platform: 'Switch' }) } });
    assert.deepEqual(crossCount('platform'), [{ value: 'PS2', total: 1, perMedia: [{ media: 'video_game', count: 1 }] }]);
  });
});

describe('photoSummary', () => {
  it('is null without a photos folder', () => {
    assert.equal(photoSummary(), null);
    resetState({ photos: { ...photos([]), configured: false } });
    assert.equal(photoSummary(), null);
  });
  it('counts the photos of each folder', () => {
    resetState({
      photos: photos([photo('a', 'pending'), photo('b', 'review'), photo('c', 'pending'), photo('d', 'other')]),
    });
    assert.deepEqual(photoSummary(), { pending: 2, review: 1 });
  });
});

describe('summary', () => {
  it('adds up the collections and gathers every part', () => {
    const s = summary();
    assert.equal(s.total, 3);
    assert.equal(s.reviewed, 1);
    assert.deepEqual(s.collections.map((c) => c.media), ['movie', 'video_game', 'book']);
    assert.deepEqual(s.missing.map((v) => v.value), ['box', 'manual']);
    assert.equal(s.photos, null);
    assert.equal(s.proposals, 0);
  });
  it('shows at most ten genres', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ genre: `G${i}` }));
    resetState({ data: { ...data(), book: items(...rows) } });
    assert.equal(summary().genres.length, 10);
  });
});
