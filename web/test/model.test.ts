import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { canNotify, columns, dataSignature, findItem, formatField, inVocabOrder, mediaKeys, openEntriesFor, proposedCount, readVocab, vocab } from '../src/core/model.js';
import { state } from '../src/core/state.js';
import type { Column } from '../src/core/api-types.js';
import { items, photo, photos, request, requests, resetState, testSchema } from './fixture.js';

beforeEach(() => resetState());

describe('mediaKeys', () => {
  it('lists the media types in the order of the schema', () => {
    assert.deepEqual(mediaKeys(), ['movie', 'video_game', 'book']);
    const { book, movie } = testSchema().media_types;
    const comic = { label: 'Comics', id_prefix: 'COM', file: 'comics.csv', formats: [], extra_columns: [] };
    resetState({ schema: { ...testSchema(), media_types: { comic, book: book!, movie: movie! } } });
    assert.deepEqual(mediaKeys(), ['comic', 'book', 'movie']);
  });
});

describe('columns', () => {
  it('gives the core columns, then the extra ones of the type', () => {
    const names = columns('video_game').map((c) => c.name);
    assert.equal(names[0], 'id');
    assert.equal(names.at(-1), 'platform');
    assert.equal(names.length, 13);
  });
});

describe('formatField', () => {
  it('is the platform column of a media type that has one', () => assert.equal(formatField('video_game'), 'platform'));
  it('is formats otherwise', () => {
    assert.equal(formatField('movie'), 'formats');
    assert.equal(formatField('book'), 'formats');
  });
  it('follows the schema, not the name of the media type', () => {
    const schema = testSchema();
    schema.media_types.book!.extra_columns.push({ name: 'device', type: 'list', values: 'platforms' });
    resetState({ schema });
    assert.equal(formatField('book'), 'device');
  });
});

describe('vocab', () => {
  const col = (values: string): Column => ({ name: 'x', type: 'list', values });
  it('gives the formats of the media type', () => assert.deepEqual(vocab(col('formats'), 'book'), ['Paperback', 'Hardcover']));
  it('gives the shared platforms', () => assert.deepEqual(vocab(col('platforms'), 'video_game'), ['PS2', 'Switch']));
  it('gives only the missing items that apply to the media type', () => {
    assert.deepEqual(vocab(col('missing_items'), 'video_game'), ['box', 'manual']);
    assert.deepEqual(vocab(col('missing_items'), 'book'), ['dust_jacket']);
  });
  it('is null for a free-text column', () => assert.equal(vocab({ name: 'notes', type: 'text' }, 'movie'), null));
});

describe('findItem', () => {
  beforeEach(() => resetState({
    data: { movie: items({ id: 'MOV-0001' }), book: items({ id: 'BOO-0001' }) },
  }));
  it('finds an item and its media type', () => {
    assert.deepEqual(findItem('BOO-0001'), { media: 'book', item: { id: 'BOO-0001' } });
  });
  it('is null for an unknown id', () => assert.equal(findItem('MOV-9999'), null));
  it('skips media types whose data is not loaded', () => assert.equal(findItem('VID-0001'), null));
});

describe('openEntriesFor', () => {
  it('gives the open review entries that mention the item', () => {
    resetState({
      queue: items(
        { id: 'Q1', status: 'open', related_ids: 'MOV-0001|MOV-0002' },
        { id: 'Q2', status: 'resolved', related_ids: 'MOV-0001' },
        { id: 'Q3', status: 'open', related_ids: 'MOV-00011' },
      ),
    });
    assert.deepEqual(openEntriesFor('MOV-0001').map((e) => e.id), ['Q1']);
  });
  it('is empty before the queue is loaded', () => assert.deepEqual(openEntriesFor('MOV-0001'), []));
});

describe('canNotify', () => {
  it('needs requests configured and at least one notifier', () => {
    resetState({ requests: requests([], { notifiers: ['mail'] }) });
    assert.equal(canNotify(), true);
    resetState({ requests: requests([]) });
    assert.equal(canNotify(), false);
    resetState({ requests: requests([], { configured: false, notifiers: ['mail'] }) });
    assert.equal(canNotify(), false);
  });
  it('is false before the requests are loaded', () => assert.ok(!canNotify()));
});

describe('proposedCount', () => {
  it('counts proposed requests without problems', () => {
    resetState({
      requests: requests([
        request({ status: 'proposed' }),
        request({ status: 'proposed', problem: 'unreadable' }),
        request({ status: 'applied' }),
        request({ status: 'proposed' }),
      ]),
    });
    assert.equal(proposedCount(), 2);
  });
  it('is 0 before the requests are loaded', () => assert.equal(proposedCount(), 0));
});

describe('dataSignature', () => {
  it('changes when a file version, the photos or the requests change, and only then', () => {
    resetState({ data: { movie: { version: 'v1', items: [] } }, queue: { version: 'q1', items: [] }, photos: photos([photo('a.jpg', 'pending')]), requests: requests([request({ id: 'R1', status: 'pending' })]) });
    const base = dataSignature();
    assert.equal(dataSignature(), base);
    state.data.movie = { version: 'v2', items: [] };
    assert.notEqual(dataSignature(), base);
    state.data.movie = { version: 'v1', items: [{ id: 'MOV-0001' }] }; // same version: same data
    assert.equal(dataSignature(), base);
    state.photos!.list[0]!.folder = 'pending/processed';
    const moved = dataSignature();
    assert.notEqual(moved, base);
    state.requests!.list[0]!.status = 'proposed';
    assert.notEqual(dataSignature(), moved);
  });
  it('does not change with a reviewer\'s heartbeat alone', () => {
    resetState({ requests: requests([request({ id: 'R1', status: 'in_progress', heartbeat_at: '2026-12-02T21:00:00Z' })]) });
    const base = dataSignature();
    state.requests!.list[0]!.heartbeat_at = '2026-12-02T21:01:00Z';
    assert.equal(dataSignature(), base);
  });
});

describe('values typed from a vocabulary', () => {
  const platforms = ['PS2', 'PS3', 'Xbox 360', 'Switch'];
  it('readVocab takes a value whatever its case and refuses the rest', () => {
    assert.equal(readVocab(platforms, 'ps3'), 'PS3');
    assert.equal(readVocab(platforms, '  xbox 360 '), 'Xbox 360');
    assert.equal(readVocab(platforms, 'PS9'), null);
    assert.equal(readVocab(platforms, ''), null);
  });
  it('readVocab takes a value by the way it is shown too', () => {
    const show = (v: string) => v.replace('_', ' ');
    assert.equal(readVocab(['cover_art', 'box'], 'Cover Art', show), 'cover_art');
    assert.equal(readVocab(['cover_art', 'box'], 'cover_art', show), 'cover_art');
  });
  it('inVocabOrder writes them in the order of the vocabulary', () => {
    assert.deepEqual(inVocabOrder(platforms, ['Switch', 'PS2']), ['PS2', 'Switch']);
    assert.deepEqual(inVocabOrder(platforms, ['Gone', 'PS3']), ['PS3']);
  });
});
