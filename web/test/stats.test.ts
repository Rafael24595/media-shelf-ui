import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import type { StatsResponse } from '../src/core/api-types.js';
import { computedText, storageCards, type MediaRef } from '../src/core/stats.js';

const MEDIA: MediaRef[] = [
  { media: 'movie', label: 'Movies', prefix: 'MOV', list: '/movies', item: (id) => `/movies/${id}/view` },
  { media: 'video_game', label: 'Video games', prefix: 'GAM', list: '/video-games', item: (id) => `/video-games/${id}/view` },
];
const MB = 1024 * 1024;
const full: StatsResponse = {
  computed: '2026-12-19T13:47:00Z', elapsed_ms: 1234,
  data: [{ name: 'movies.csv', bytes: 300 * 1024, rows: 795, modified: '' }, { name: 'shelf.json', bytes: 900, rows: 0, modified: '' }],
  images: {
    gallery: {
      by_prefix: { MOV: { files: 10, bytes: 100 * MB }, GAM: { files: 2, bytes: 20 * MB }, XYZ: { files: 1, bytes: MB } },
      items: { MOV: 8, GAM: 2, XYZ: 1 }, shared: { files: 1, bytes: 4 * MB }, shared_by_prefix: { MOV: { files: 1, bytes: 4 * MB } },
      largest: [{ id: 'MOV-0001', name: 'cover.jpg', bytes: 15 * MB }, { id: 'XYZ-0001', name: 'a.png', bytes: MB }],
    },
    thumbs: { files: 20, bytes: 2 * MB }, trash: { files: 3, bytes: 6 * MB },
  },
  photos: { folders: [{ name: '', files: 1, bytes: MB }, { name: 'pending', files: 4, bytes: 9 * MB }], thumbs: { files: 5, bytes: MB }, trash: { files: 0, bytes: 0 } },
};

describe('storageCards', () => {
  it('draws the data files, images, largest, photos and what can be freed', () => {
    const cards = storageCards(full, MEDIA);
    assert.deepEqual(cards.map((c) => c.title), ['Data files', 'Item images', 'Largest images', 'Photos', 'Can be freed']);
    const [data, images, largest, photos, free] = cards;
    assert.equal(data!.big, '301 KB');
    assert.deepEqual(data!.rows.map((r) => r.value), ['795 rows · 300 KB', '900 B'], 'rows only for CSV files');
    assert.equal(images!.big, '119 MB', 'own images and thumbnails: an image shared with a photo takes no space of its own');
    assert.equal(images!.sub, '13 images of 11 items, with their thumbnails');
    assert.deepEqual(images!.rows.map((r) => [r.label, r.value]), [
      ['Movies', '96.0 MB · 8 items'], ['Video games', '20.0 MB · 2 items'], ['Other (XYZ)', '1.0 MB · 1 item'],
      ['Thumbnails', '2.0 MB · 20 files'], ['Shared with photos, not counted', '4.0 MB · 1 image'],
    ], 'the counted lines add up to the total: 96 + 20 + 1 + 2 = 119');
    assert.match(images!.rows[0]!.note ?? '', /1 image \(4\.0 MB\)/, 'a type with shared images says so');
    assert.equal(images!.rows[1]!.note, undefined);
    assert.equal(images!.rows[0]!.href, '/movies');
    assert.deepEqual(largest!.rows.map((r) => [r.label, r.href]), [['MOV-0001 · cover.jpg', '/movies/MOV-0001/view'], ['XYZ-0001 · a.png', undefined]], 'the item\'s page; none for an unknown kind');
    assert.deepEqual(photos!.rows.map((r) => r.label), ['(top folder)', 'pending', 'Thumbnails']);
    assert.equal(free!.big, '6.0 MB', 'only the trash: thumbnails are made again');
    assert.deepEqual(free!.rows.map((r) => [r.label, r.value, r.href]), [['Photo trash', '0 B · 0 files', undefined], ['Image trash', '6.0 MB · 3 files', '/photos#image-trash']],
      'each trash leads to itself on Photos, when there is something in it');
  });

  it('leaves out what is not configured', () => {
    const cards = storageCards({ ...full, images: undefined, photos: undefined }, MEDIA);
    assert.deepEqual(cards.map((c) => c.title), ['Data files']);
  });
});

describe('computedText', () => {
  it('says how long the figures took', () => assert.match(computedText(full), /^Worked out at \d\d:\d\d in 1,234 ms$/));
});
