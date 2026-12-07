import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import type { Item } from '../src/core/api-types.js';
import { parseRoute } from '../src/core/urls.js';
import {
  acquirePrefill, changedWishFields, changeMedia, duplicatesOf, duplicateWarning, filterWishes, parseWishlist,
  readLink, siteOf, wantedEdition, wishDraft, wishlistQuery, wishSummary,
} from '../src/core/wishlist.js';
import { items, resetState } from './fixture.js';

const wish = (fields: Record<string, string>): Item =>
  ({ id: 'WSH-0001', status: 'wanted', priority: 'normal', media_type: 'movie', original_title: 'Alien', created: '2026-12-01', ...fields }) as Item;

const wishlist = (...rows: Item[]) => ({ version: 'w1', items: rows, owned: {} });

beforeEach(() => resetState());

const parse = (query: string) => parseWishlist(new URLSearchParams(query));

describe('parseWishlist and wishlistQuery', () => {
  it('show the wanted wishes by default', () => {
    assert.deepEqual(parse(''), { q: '', status: 'wanted', media: '', priority: '' });
    assert.equal(wishlistQuery(parse('')), '');
  });
  it('read and write every parameter', () => {
    const query = '?q=dune&status=acquired&media=video-games&priority=high';
    assert.deepEqual(parse(query), { q: 'dune', status: 'acquired', media: 'video_game', priority: 'high' });
    assert.equal(wishlistQuery(parse(query)), query);
  });
  it('keep status=all for every status', () => {
    assert.equal(parse('status=all').status, '');
    assert.equal(wishlistQuery(parse('status=all')), '?status=all');
  });
  it('ignore unknown values', () => {
    assert.deepEqual(parse('status=bought&media=comics&priority=urgent'), { q: '', status: 'wanted', media: '', priority: '' });
  });
});

describe('the wishlist addresses', () => {
  it('are the list, a wish and a new one', () => {
    assert.deepEqual(parseRoute('/wishlist', '?status=all'), { kind: 'wishlist', id: null, key: '/wishlist?status=all' });
    assert.deepEqual(parseRoute('/wishlist/WSH-0003', ''), { kind: 'wishlist', id: 'WSH-0003', key: '/wishlist' });
    assert.deepEqual(parseRoute('/wishlist/new', ''), { kind: 'wishlist', id: 'new', key: '/wishlist' });
    assert.equal(parseRoute('/wishlist/WSH-0003/x', '').kind, 'notfound');
  });
});

describe('filterWishes', () => {
  const all = [
    wish({ id: 'WSH-0001', priority: 'low', created: '2026-12-01' }),
    wish({ id: 'WSH-0002', priority: 'high', created: '2026-11-01', original_title: 'Dune', notes: 'the steelbook' }),
    wish({ id: 'WSH-0003', priority: 'normal', created: '2026-12-03', media_type: 'book', original_title: 'Solaris', creator: 'Stanisław Lem' }),
    wish({ id: 'WSH-0004', priority: 'high', created: '2026-12-02', media_type: 'video_game', original_title: 'Elden Ring' }),
    wish({ id: 'WSH-0005', status: 'acquired', priority: 'high', created: '2026-12-04' }),
  ];
  const ids = (query: string) => filterWishes(all, parse(query)).map((w) => w.id);

  it('order by priority, then the most recent first', () => {
    assert.deepEqual(ids(''), ['WSH-0004', 'WSH-0002', 'WSH-0003', 'WSH-0001']);
  });
  it('filter by status, type and priority', () => {
    assert.deepEqual(ids('status=acquired'), ['WSH-0005']);
    assert.deepEqual(ids('status=all&priority=high'), ['WSH-0005', 'WSH-0004', 'WSH-0002']);
    assert.deepEqual(ids('media=books'), ['WSH-0003']);
  });
  it('search the title, creator, edition and notes, ignoring case', () => {
    assert.deepEqual(ids('q=steelbook'), ['WSH-0002']);
    assert.deepEqual(ids('q=lem'), ['WSH-0003']);
    assert.deepEqual(ids('q=ELDEN'), ['WSH-0004']);
  });
});

describe('links', () => {
  it('are shown by their site', () => {
    assert.equal(siteOf('https://www.amazon.es/dp/B0CL'), 'amazon.es');
    assert.equal(siteOf('http://shop.example.org/p?id=1'), 'shop.example.org');
    assert.equal(siteOf('not a url'), 'not a url');
  });
  it('are read only when they are absolute web addresses', () => {
    assert.equal(readLink(' https://www.example.com/a '), 'https://www.example.com/a');
    assert.equal(readLink('https://example.com/a|b'), 'https://example.com/a%7Cb', 'a | would split the list');
    for (const bad of ['www.example.com', 'ftp://example.com/x', 'https://example.com/a b', '/relative', 'https://']) {
      assert.equal(readLink(bad), null, bad);
    }
  });
});

describe('wantedEdition', () => {
  it('says the platforms or formats, then the edition', () => {
    assert.equal(wantedEdition({ formats: 'DVD|Blu-ray', edition: 'Steelbook' }), 'DVD or Blu-ray · Steelbook');
    assert.equal(wantedEdition({ formats: 'Physical', platform: 'PS2|Switch' }), 'PS2 or Switch');
    assert.equal(wantedEdition({}), '');
  });
});

describe('the wish form', () => {
  it('starts a new wish as a normal one of the filtered type, or the first type', () => {
    assert.equal(wishDraft(null).media_type, 'movie');
    assert.equal(wishDraft(null, 'book').media_type, 'book');
    assert.equal(wishDraft(null).priority, 'normal');
  });
  it('sends only what changed, trimmed', () => {
    const w = wish({ notes: 'x' });
    const draft = { ...wishDraft(w), notes: ' x ', edition: ' Steelbook ' };
    assert.deepEqual(changedWishFields(draft, w), { edition: 'Steelbook' });
    assert.equal(Object.keys(changedWishFields(wishDraft(null), null)).length, 10, 'every field of a new wish');
  });
  it('drops the formats and platforms the new type does not have', () => {
    const draft = { media_type: 'video_game', formats: 'Physical|Digital', platform: 'PS2' };
    assert.deepEqual(changeMedia(draft, 'movie'), ['Physical', 'Digital', 'PS2']);
    assert.deepEqual(draft, { media_type: 'movie', formats: '', platform: '' });
    const movie = { media_type: 'movie', formats: 'DVD' };
    assert.deepEqual(changeMedia(movie, 'movie'), []);
    assert.equal(movie.formats, 'DVD');
  });
});

describe('acquirePrefill', () => {
  it('fills the new item from the wish', () => {
    assert.deepEqual(acquirePrefill(wish({ creator: 'Ridley Scott', release_date: '1979', formats: 'Blu-ray', edition: 'Alien: el octavo pasajero' })), {
      original_title: 'Alien', creator: 'Ridley Scott', release_date: '1979', formats: 'Blu-ray', edition_title: 'Alien: el octavo pasajero',
    });
  });
  it('leaves the format and platform to choose when the wish names several', () => {
    assert.deepEqual(acquirePrefill(wish({ media_type: 'video_game', formats: 'Physical|Digital', platform: 'PS2' })), {
      original_title: 'Alien', platform: 'PS2',
    });
  });
});

describe('duplicates of a wish', () => {
  beforeEach(() => resetState({
    data: { movie: items({ id: 'MOV-0001', original_title: 'Alien' }), video_game: items({ id: 'VID-0001', original_title: 'Dune' }) },
    wishlist: wishlist(wish({ id: 'WSH-0001', original_title: 'Dune' }), wish({ id: 'WSH-0002', original_title: 'Alien', status: 'discarded' })),
  }));

  it('are owned items and wanted wishes of the same type and title, ignoring case', () => {
    assert.deepEqual(duplicatesOf({ media_type: 'movie', original_title: ' alien ' }), { owned: ['MOV-0001'], wanted: [] });
    assert.deepEqual(duplicatesOf({ media_type: 'movie', original_title: 'DUNE' }), { owned: [], wanted: ['WSH-0001'] });
    assert.deepEqual(duplicatesOf({ media_type: 'book', original_title: 'Dune' }), { owned: [], wanted: [] });
  });
  it('leave out the wish being edited', () => {
    assert.deepEqual(duplicatesOf({ media_type: 'movie', original_title: 'Dune' }, 'WSH-0001'), { owned: [], wanted: [] });
  });
  it('are asked about before saving', () => {
    assert.equal(duplicateWarning({ owned: [], wanted: [] }), null);
    assert.equal(duplicateWarning({ owned: ['MOV-0001'], wanted: ['WSH-0001'] }),
      'This title is already in the shelf: you already own it (MOV-0001) and it is already wanted (WSH-0001). Save the wish anyway?');
  });
});

describe('wishSummary', () => {
  it('counts the wanted wishes by priority', () => {
    resetState({ wishlist: wishlist(wish({ priority: 'high' }), wish({ priority: 'low' }), wish({ priority: 'high' }), wish({ priority: 'high', status: 'acquired' })) });
    assert.deepEqual(wishSummary(), { wanted: 3, byPriority: [{ priority: 'high', count: 2 }, { priority: 'low', count: 1 }] });
  });
  it('is empty without wishes', () => assert.deepEqual(wishSummary(), { wanted: 0, byPriority: [] }));
});
