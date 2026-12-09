import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import {
  changedFields, entriesFor, entryDraft, entryOption, entryPhotos, filterEntries, focusEntry, freshPhotos, groupByMedia,
  othersPhotos, parseQueue, photosToUnbind, queueQuery, relatedRows, reviewAndResolveLabel, sharedMark, sharedWith, unassignedPhotos,
  unreviewedRelated, withPhoto,
} from '../src/core/queue.js';
import type { Item } from '../src/core/api-types.js';
import { items, photo, photos, resetState } from './fixture.js';

beforeEach(() => resetState());

const parse = (query: string) => parseQueue(new URLSearchParams(query));

describe('parseQueue and queueQuery', () => {
  it('show open entries by default', () => {
    assert.deepEqual(parse(''), { q: '', status: 'open', reason: '', media: '' });
    assert.equal(queueQuery(parse('')), '');
  });
  it('read and write every parameter', () => {
    const query = '?q=box&status=resolved&reason=ambiguous&media=video-games';
    assert.deepEqual(parse(query), { q: 'box', status: 'resolved', reason: 'ambiguous', media: 'video_game' });
    assert.equal(queueQuery(parse(query)), query);
  });
  it('keep status=all for every status', () => {
    assert.equal(parse('status=all').status, '');
    assert.equal(queueQuery(parse('status=all')), '?status=all');
  });
  it('ignore unknown values', () => {
    assert.deepEqual(parse('status=closed&reason=lost&media=comics'), { q: '', status: 'open', reason: '', media: '' });
  });
});

describe('focusEntry', () => {
  it('is the entry id searched for', () => assert.equal(focusEntry(' REV-0012 '), 'REV-0012'));
  it('is null for any other search', () => {
    assert.equal(focusEntry('REV-12'), null);
    assert.equal(focusEntry('REV-0012 box'), null);
  });
});

describe('filterEntries', () => {
  const entries = [
    { id: 'REV-0001', status: 'open', reason: 'ambiguous', media_type: 'movie', description: 'Caja de Alien' },
    { id: 'REV-0002', status: 'resolved', reason: 'needs_check', media_type: 'book', description: 'Edición' },
    { id: 'REV-0003', status: 'open', reason: 'needs_check', media_type: '', description: 'Sin tipo' },
  ];
  const ids = (query: string) => filterEntries(entries, parse(query)).map((e) => e.id);
  it('filters by status, reason and media type', () => {
    assert.deepEqual(ids(''), ['REV-0001', 'REV-0003']);
    assert.deepEqual(ids('status=all&reason=needs_check'), ['REV-0002', 'REV-0003']);
    assert.deepEqual(ids('status=all&media=books'), ['REV-0002']);
  });
  it('searches every field, without accents or case', () => {
    assert.deepEqual(ids('status=all&q=EDICION'), ['REV-0002']);
    assert.deepEqual(ids('q=rev-0003'), ['REV-0003']);
  });
});

describe('photos of the review folder', () => {
  beforeEach(() => resetState({
    photos: photos([
        photo('REV-0001-a.jpg', 'review'),
        photo('REV-0001-b.jpg', 'review'),
        photo('REV-00011.jpg', 'review'),
        photo('loose.jpg', 'review'),
        photo('REV-0001-c.jpg', 'pending'),
        photo('REV-0009-x.jpg', 'review'),
    ]),
  }));
  const entry = { id: 'REV-0001', photo: 'REV-0001-a.jpg' };

  it('fresh photos are named after the entry and not listed yet', () => {
    assert.deepEqual(freshPhotos(entry), ['REV-0001-b.jpg']);
    assert.deepEqual(entryPhotos(entry), ['REV-0001-a.jpg', 'REV-0001-b.jpg']);
  });
  it('unassigned photos are listed by no entry and named after none', () => {
    const entries = [entry, { id: 'REV-0002', photo: 'loose.jpg' }];
    // REV-00011 is not REV-0001; REV-0009 has no entry
    assert.deepEqual(unassignedPhotos(entries), ['REV-00011.jpg', 'REV-0009-x.jpg']);
  });
  it('there are none without a photos folder', () => {
    resetState();
    assert.deepEqual(freshPhotos(entry), []);
    assert.deepEqual(unassignedPhotos([]), []);
  });
});

describe('photos in several entries', () => {
  beforeEach(() => resetState({ photos: photos([photo('shelf.jpg', 'review'), photo('REV-0002-box.jpg', 'review'), photo('other.jpg', 'review')]) }));
  const entries: Item[] = [
    { id: 'REV-0001', status: 'open', photo: 'shelf.jpg', media_type: 'movie', description: 'Box set of westerns' },
    { id: 'REV-0002', status: 'open', photo: 'other.jpg', media_type: 'video_game', description: 'Cartridge without label' },
    { id: 'REV-0003', status: 'open', photo: 'shelf.jpg|other.jpg', description: 'Second row' },
    { id: 'REV-0004', status: 'resolved', photo: 'shelf.jpg', description: 'Closed' },
  ];

  it('sharedWith names the other open entries with the photo, fresh ones included', () => {
    assert.deepEqual(sharedWith('shelf.jpg', entries, 'REV-0001'), ['REV-0003']);
    assert.deepEqual(sharedWith('shelf.jpg', entries), ['REV-0001', 'REV-0003']);
    assert.deepEqual(sharedWith('REV-0002-box.jpg', entries, 'REV-0001'), ['REV-0002']);
    assert.deepEqual(sharedWith('other.jpg', entries, 'REV-0002'), ['REV-0003']);
  });
  it('sharedMark names one entry or counts several', () => {
    assert.equal(sharedMark([]), '');
    assert.equal(sharedMark(['REV-0003']), '+REV-0003');
    assert.equal(sharedMark(['REV-0002', 'REV-0003']), '+2');
  });
  it('entriesFor offers the open entries without the photo, searched by id, type or text', () => {
    assert.deepEqual(entriesFor('shelf.jpg', entries).map((e) => e.id), ['REV-0002']);
    assert.deepEqual(entriesFor('other.jpg', entries).map((e) => e.id), ['REV-0001']);
    assert.deepEqual(entriesFor('new.jpg', entries, 'video GAMES').map((e) => e.id), ['REV-0002']);
    assert.deepEqual(entriesFor('new.jpg', entries, 'rev-0003').map((e) => e.id), ['REV-0003']);
    assert.deepEqual(entriesFor('new.jpg', entries, 'western').map((e) => e.id), ['REV-0001']);
    assert.deepEqual(entriesFor('REV-0002-box.jpg', entries).map((e) => e.id), ['REV-0001', 'REV-0003'], 'not the entry it is named after');
  });
  it('withPhoto adds the photo and lists the fresh ones', () => {
    assert.equal(withPhoto(entries[0]!, 'other.jpg'), 'shelf.jpg|other.jpg');
    assert.equal(withPhoto(entries[1]!, 'shelf.jpg'), 'other.jpg|REV-0002-box.jpg|shelf.jpg');
  });
  it('photosToUnbind names the photos named after the entry that its list dropped', () => {
    const e = entries[1]!; // REV-0002: other.jpg listed, REV-0002-box.jpg fresh
    assert.deepEqual(photosToUnbind(e, 'other.jpg|REV-0002-box.jpg'), []);
    assert.deepEqual(photosToUnbind(e, 'other.jpg'), ['REV-0002-box.jpg']);
    assert.deepEqual(photosToUnbind(e, ''), ['REV-0002-box.jpg'], 'a photo not named after it is just dropped');
  });
  it('othersPhotos lists the photos of the other open entries once, with their entries', () => {
    assert.deepEqual(othersPhotos(entries, 'REV-0001'), [
      { name: 'other.jpg', ids: ['REV-0002', 'REV-0003'] },
      { name: 'REV-0002-box.jpg', ids: ['REV-0002'] },
      { name: 'shelf.jpg', ids: ['REV-0003'] },
    ]);
  });
});

describe('entryOption', () => {
  it('shows the id and the description, cut at 60 characters', () => {
    assert.equal(entryOption({ id: 'REV-0001', description: 'Corta' }), 'REV-0001 · Corta');
    assert.equal(entryOption({ id: 'REV-0001', description: 'x'.repeat(61) }), `REV-0001 · ${'x'.repeat(60)}…`);
    assert.equal(entryOption({ id: 'REV-0001', description: 'x'.repeat(60) }), `REV-0001 · ${'x'.repeat(60)}`);
  });
});

describe('related rows', () => {
  beforeEach(() => resetState({
    data: {
      movie: items({ id: 'MOV-0001', reviewed: 'true' }, { id: 'MOV-0002', reviewed: 'false' }),
      book: items({ id: 'BOO-0001', reviewed: 'false' }),
    },
  }));
  const entry = { id: 'REV-0001', related_ids: 'MOV-0001|MOV-0002|MOV-9999|BOO-0001' };

  it('find the items that exist', () => {
    assert.deepEqual(relatedRows(entry).map(({ id, found }) => [id, found?.media ?? null]),
      [['MOV-0001', 'movie'], ['MOV-0002', 'movie'], ['MOV-9999', null], ['BOO-0001', 'book']]);
  });
  it('unreviewed are the existing ones not reviewed yet', () => {
    assert.deepEqual(unreviewedRelated(entry), ['MOV-0002', 'BOO-0001']);
  });
  it('are grouped by media type to mark them reviewed', () => {
    assert.deepEqual(groupByMedia(['MOV-0002', 'BOO-0001', 'MOV-0001']), { movie: ['MOV-0002', 'MOV-0001'], book: ['BOO-0001'] });
  });
});

describe('reviewAndResolveLabel', () => {
  it('names one row, or counts several', () => {
    assert.equal(reviewAndResolveLabel(['MOV-0001']), 'Mark MOV-0001 reviewed and resolve');
    assert.equal(reviewAndResolveLabel(['MOV-0001', 'MOV-0002']), 'Mark 2 rows reviewed and resolve');
  });
});

describe('entryDraft and changedFields', () => {
  it('a new entry starts as needs_check with nothing else', () => {
    const d = entryDraft(null);
    assert.equal(d.reason, 'needs_check');
    assert.ok(Object.entries(d).every(([k, v]) => k === 'reason' || v === ''));
  });
  it('an existing entry brings its fields and its fresh photos', () => {
    resetState({ photos: photos([photo('REV-0001-b.jpg', 'review')]) });
    const e = { id: 'REV-0001', status: 'open', reason: 'ambiguous', media_type: 'movie', description: 'd', question: 'q', candidates: '', related_ids: '', photo: 'a.jpg', location: '', notes: 'n', created: '2026-01-01' };
    const d = entryDraft(e);
    assert.equal(d.photo, 'a.jpg|REV-0001-b.jpg');
    assert.equal(d.notes, 'n');
    assert.equal(d.id, undefined);
    assert.equal(d.created, undefined);
  });
  it('changedFields ignores spaces around values', () => {
    const e = { id: 'REV-0001', description: 'd', notes: '' };
    assert.deepEqual(changedFields({ description: ' d ', notes: 'nuevo' }, e), { notes: 'nuevo' });
  });
});
