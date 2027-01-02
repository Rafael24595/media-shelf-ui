import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { detailHref, itemHref, legacyHash, listHref, mediaOfSlug, openHref, parseRoute, slugOf, type Route } from '../src/core/urls.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

describe('slugOf and mediaOfSlug', () => {
  it('turn a media type into the path of its file and back', () => {
    assert.equal(slugOf('video_game'), 'video-games');
    assert.equal(mediaOfSlug('video-games'), 'video_game');
  });
  it('find no media type for an unknown path', () => assert.equal(mediaOfSlug('comics'), undefined));
});

describe('listHref and itemHref', () => {
  it('return to the last query of the list', () => {
    assert.equal(listHref('movie'), '/movies');
    resetState({ lastQuery: { movie: '?q=alien' } });
    assert.equal(listHref('movie'), '/movies?q=alien');
  });
  it('address an item under its list', () => assert.equal(itemHref('book', 'BOO-0001'), '/books/BOO-0001'));
});

describe('detailHref and openHref', () => {
  it("address an item's page apart from its form (ADR-0054)", () => assert.equal(detailHref('video_game', 'VID-0001'), '/video-games/VID-0001/view'));
  it('lead a click to the form over the list as it is, or to the page', () => {
    assert.equal(openHref('movie', 'MOV-0001', 'edit', '?q=alien'), '/movies/MOV-0001?q=alien');
    assert.equal(openHref('movie', 'MOV-0001', 'view', '?q=alien'), '/movies/MOV-0001/view', 'the page keeps no list query');
  });
});

describe('parseRoute', () => {
  const cases: [path: string, search: string, want: Route][] = [
    ['/', '', { kind: 'home', key: '/' }],
    ['/queue', '?reason=duplicate', { kind: 'queue', key: '/queue?reason=duplicate' }],
    ['/validate', '', { kind: 'validate', key: '/validate' }],
    ['/phone', '', { kind: 'phone', key: '/phone' }],
    ['/storage', '', { kind: 'storage', key: '/storage' }],
    ['/taste', '', { kind: 'taste', key: '/taste' }],
    ['/photos', '', { kind: 'photos', key: '/photos' }],
    ['/proposals', '', { kind: 'proposals', key: '/proposals' }],
    ['/movies', '?page=2', { kind: 'collection', media: 'movie', id: null, key: '/movies?page=2' }],
    ['/video-games/VID-0001', '?q=x', { kind: 'collection', media: 'video_game', id: 'VID-0001', key: '/video-games?q=x' }],
    ['/movies/MOV-0001/view', '?x=1', { kind: 'detail', media: 'movie', id: 'MOV-0001', key: '/movies/MOV-0001/view' }],
    ['/movies/MOV-0001/extra', '', { kind: 'notfound', key: '/movies/MOV-0001/extra' }],
    ['/comics', '', { kind: 'notfound', key: '/comics' }],
  ];
  for (const [path, search, want] of cases) {
    it(`${path}${search}`, () => assert.deepEqual(parseRoute(path, search), want));
  }
  it('keeps the item out of the key, so the drawer does not redraw the list', () => {
    assert.equal(parseRoute('/movies/MOV-0001', '').key, parseRoute('/movies', '').key);
  });
  it('ignores a trailing slash', () => assert.equal(parseRoute('/queue/', '').kind, 'queue'));
});

describe('legacyHash', () => {
  const cases: [hash: string, want: string][] = [
    ['#/c/movie', '/movies'],
    ['#/c/book/BOO-0001', '/books/BOO-0001'],
    ['#/c/comic', '/'],
    ['#/queue', '/queue'],
    ['#/validate', '/validate'],
    ['#/whatever', '/'],
  ];
  for (const [hash, want] of cases) {
    it(`${hash} → ${want}`, () => assert.equal(legacyHash(hash), want));
  }
});
