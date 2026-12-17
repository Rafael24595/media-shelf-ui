import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { changedItemFields, formSections, hasChanges, itemDraft, showsRequired } from '../src/core/item.js';
import { columns } from '../src/core/model.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

describe('itemDraft', () => {
  it('copies an existing item', () => {
    const original = { id: 'MOV-0001', consumed: 'true' };
    const draft = itemDraft(original);
    assert.deepEqual(draft, original);
    draft.consumed = 'false';
    assert.equal(original.consumed, 'true');
  });
  it('starts a new item not consumed and not reviewed, with the given values', () => {
    assert.deepEqual(itemDraft(null), { consumed: 'false', reviewed: 'false' });
    assert.deepEqual(itemDraft(null, { genre: 'Drama', consumed: 'true' }), { consumed: 'true', reviewed: 'false', genre: 'Drama' });
  });
});

describe('changedItemFields', () => {
  it('sends every field of a new item, trimmed, without the id', () => {
    const fields = changedItemFields('movie', { id: 'X', original_title: ' Alien ', consumed: 'false' }, null);
    assert.equal(fields.id, undefined);
    assert.equal(fields.original_title, 'Alien');
    assert.equal(fields.genre, '');
    assert.equal(Object.keys(fields).length, 13); // the 14 columns of a movie, without the id
  });
  it('sends only what changed in an existing item', () => {
    const original = { id: 'MOV-0001', original_title: 'Alien', genre: 'Horror', consumed: 'true' };
    const draft = { ...original, genre: ' Horror ', consumed: 'false', tags: 'clásico' };
    assert.deepEqual(changedItemFields('movie', draft, original), { consumed: 'false', tags: 'clásico' });
  });
  it('sends a field that was emptied', () => {
    const original = { id: 'MOV-0001', genre: 'Horror' };
    assert.deepEqual(changedItemFields('movie', { ...original, genre: '  ' }, original), { genre: '' });
  });
});

describe('hasChanges', () => {
  it('ignores spaces around values and fields outside the schema', () => {
    const initial = { genre: 'Horror' };
    assert.ok(!hasChanges('movie', { genre: 'Horror ', other: 'x' }, initial));
    assert.ok(hasChanges('movie', { genre: 'Drama' }, initial));
    assert.ok(hasChanges('video_game', { platform: 'PS2' }, {}));
  });
});

describe('showsRequired', () => {
  it('marks required columns, except booleans and the id', () => {
    assert.ok(showsRequired({ name: 'x', required: true, type: 'string' }));
    assert.ok(!showsRequired({ name: 'x', required: true, type: 'boolean' }));
    assert.ok(!showsRequired({ name: 'x', required: true, type: 'id' }));
    assert.ok(!showsRequired({ name: 'x', type: 'string' }));
  });
});

describe('formSections', () => {
  const section = (media: string, title: string) => formSections(media).find((s) => s.title === title)?.columns.map((c) => c.name) ?? [];
  it('puts every column in one section, keeping the schema order inside each', () => {
    const sections = formSections('movie');
    assert.deepEqual(sections.map((s) => s.title), ['Edition', 'Content', 'Personal', 'Copy']);
    const all = sections.flatMap((s) => s.columns.map((c) => c.name));
    assert.equal(new Set(all).size, all.length);
    assert.deepEqual([...all].sort(), columns('movie').map((c) => c.name).sort());
  });
  it("puts a video game's formats in Copy, where each copy says its own (media-shelf ADR-0024)", () => {
    assert.ok(!section('video_game', 'Edition').includes('formats'));
    assert.ok(section('video_game', 'Edition').includes('platform'));
    assert.ok(section('video_game', 'Copy').includes('formats'));
    assert.ok(section('movie', 'Edition').includes('formats'), 'a movie\'s formats name its copies');
  });
  it('puts the favourite by the rating, though it is last in the schema (media-shelf ADR-0028)', () => {
    assert.deepEqual(section('movie', 'Personal'), ['consumed', 'favorite', 'tags', 'notes', 'reviewed']);
  });
  it('leaves the columns it does not name, extra ones included, in Content', () => {
    const content = section('movie', 'Content');
    assert.deepEqual(content, ['genre', 'creator', 'countries', 'actors']);
  });
  it('puts the platform and the ISBN with the edition', () => {
    assert.ok(section('video_game', 'Edition').includes('platform'));
    assert.ok(section('book', 'Edition').includes('isbn'));
  });
});
