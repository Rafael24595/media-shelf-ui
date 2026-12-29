import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import type { Column, Item, Request } from '../src/core/api-types.js';
import { phoneState, seenWhen } from '../src/core/phone.js';
import {
  entrySub, entryTitle, entryValue, firstLine, newestFirst, QUEUE_ORDERS, queueOrdered, readyCount, requestStatus, requestSub, requestTitle, requestsShown,
} from '../src/phone/review-show.js';
import { browse, copiesShown, copyName, copyState, fold, opensInPage, ordered, shown, sorts, subtitle } from '../src/phone/show.js';

// clean drops the fields a copy does not have, as copiesShown does.
const clean = (c: Record<string, unknown>) => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined && v !== '' && v !== false));
import { resetState } from './fixture.js';

const movies: Item[] = [
  { id: 'MOV-0001', original_title: 'The Bridges of Madison County', printed_title: 'Los puentes de Madison', creator: 'Clint Eastwood', release_date: '1995', formats: 'DVD|Blu-ray' },
  { id: 'MOV-0002', original_title: 'Amélie', printed_title: 'Amélie', creator: 'Jean-Pierre Jeunet', formats: 'DVD' },
];
const games: Item[] = [{ id: 'GAM-0001', original_title: 'Madison', printed_title: 'Madison', creator: 'Bloodious Games', formats: 'Physical' }];
const wishes: Item[] = [{ id: 'WSH-0001', media_type: 'movie', original_title: 'Madison Avenue', creator: '' }];

describe('browse', () => {
  it('lists the whole collection without a query, in its order', () => {
    assert.deepEqual(browse(movies, '').map((i) => i.id), ['MOV-0001', 'MOV-0002']);
  });
  it('keeps the rows with every word, without case or accents', () => {
    assert.deepEqual(browse(movies, 'madison').map((i) => i.id), ['MOV-0001']);
    assert.deepEqual(browse(movies, 'AMELIE').map((i) => i.id), ['MOV-0002']);
    assert.deepEqual(browse(movies, 'eastwood puentes').map((i) => i.id), ['MOV-0001']);
    assert.deepEqual(browse(movies, 'mov-0002').map((i) => i.id), ['MOV-0002']);
    assert.deepEqual(browse(games, 'puentes'), []);
  });
  it('looks where the computer\'s search looks by default: tags, genre, countries by name, notes', () => {
    const tagged: Item[] = [
      { id: 'MOV-0003', original_title: 'Akira', printed_title: 'Akira', creator: 'Katsuhiro Otomo', tags: 'anime|cyberpunk', genre: 'science_fiction', countries: 'JP', notes: 'Steelbook edition' },
      { id: 'MOV-0004', original_title: 'Heat', printed_title: 'Heat', creator: 'Michael Mann', tags: 'heist', countries: 'US' },
    ];
    assert.deepEqual(browse(tagged, 'anime').map((i) => i.id), ['MOV-0003'], 'a tag');
    assert.deepEqual(browse(tagged, 'heist mann').map((i) => i.id), ['MOV-0004'], 'a tag and the creator');
    assert.deepEqual(browse(tagged, 'science_fiction').map((i) => i.id), ['MOV-0003'], 'the genre');
    assert.deepEqual(browse(tagged, 'steelbook').map((i) => i.id), ['MOV-0003'], 'the notes');
    assert.deepEqual(browse(tagged, 'US').map((i) => i.id), ['MOV-0004'], 'a country code');
    assert.deepEqual(browse(tagged, 'united states').map((i) => i.id), ['MOV-0004'], 'and its name');
  });
});

describe('ordered', () => {
  const rows: Item[] = [
    { id: 'MOV-0002', printed_title: 'Amélie', release_date: '2001', creator: 'Jean-Pierre Jeunet' },
    { id: 'MOV-0003', printed_title: 'casablanca', release_date: '1942', creator: 'Michael Curtiz' },
    { id: 'MOV-0001', printed_title: 'Brazil', release_date: '1985', creator: 'Terry Gilliam' },
  ];
  const ids = (column: string, dir: 1 | -1 = 1) => ordered(rows, column, dir).map((i) => i.id);
  it('sorts as the computer\'s list sorts a column, either way', () => {
    assert.deepEqual(ids('id'), ['MOV-0001', 'MOV-0002', 'MOV-0003']);
    assert.deepEqual(ids('id', -1), ['MOV-0003', 'MOV-0002', 'MOV-0001'], 'the last catalogued first');
    assert.deepEqual(ids('printed_title'), ['MOV-0002', 'MOV-0001', 'MOV-0003'], 'without case or accents');
    assert.deepEqual(ids('release_date', -1), ['MOV-0002', 'MOV-0001', 'MOV-0003']);
    assert.deepEqual(ids('creator'), ['MOV-0002', 'MOV-0003', 'MOV-0001']);
  });
  it('sorts wishes by their original title, and by fewer columns', () => {
    const wished: Item[] = [{ id: 'WSH-0001', original_title: 'Zodiac' }, { id: 'WSH-0002', original_title: 'Alien' }];
    assert.deepEqual(ordered(wished, 'printed_title', 1, true).map((i) => i.id), ['WSH-0002', 'WSH-0001']);
    assert.deepEqual(sorts('wish').map(([c]) => c), ['id', 'printed_title', 'creator', 'release_date', 'created'], 'when it was noted too');
  });
});

describe('subtitle', () => {
  it('names the id, year, creator and formats', () => {
    assert.equal(subtitle(movies[0]!), 'MOV-0001 · 1995 · Clint Eastwood · DVD · Blu-ray');
    assert.equal(subtitle(wishes[0]!), 'WSH-0001');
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
  beforeEach(() => resetState());
  const scale = { 3: 'Good (light wear)', 5: 'New / sealed' };
  it('shows one copy for the whole edition', () => {
    assert.deepEqual(copiesShown({ id: 'x', formats: 'DVD|Blu-ray', condition: '3', missing_items: 'slipcover' }, 'movie', scale),
      [{ name: 'DVD + Blu-ray', kinds: [], held: undefined, condition: '3', conditionName: 'Good (light wear)', missing: ['slipcover'] }].map(clean));
  });
  it('shows each copy with its own state and kinds of edition', () => {
    const copies = copiesShown({ id: 'x', formats: 'DVD|Blu-ray|4K UHD', condition: 'DVD:3|Blu-ray+4K UHD:5', missing_items: 'Blu-ray+4K UHD:cover_art', edition_types: 'Blu-ray+4K UHD:steelbook' }, 'movie', scale);
    assert.deepEqual(copies.map(copyName), ['DVD', 'Blu-ray + 4K UHD · Steelbook']);
    assert.deepEqual(copies.map(copyState), ['3 · Good (light wear)', '5 · New / sealed · missing cover art']);
    assert.deepEqual(copies[1]!.kinds, ['Steelbook']);
    const bare = copiesShown({ id: 'x', formats: 'DVD', condition: '', missing_items: '' }, 'movie');
    assert.equal(bare[0]!.unnoted, true);
    assert.deepEqual(bare.map(copyState), ['No condition noted']);
  });
  it("names a game's copies by platform, with what each is held in (media-shelf ADR-0024)", () => {
    const copies = copiesShown({ id: 'x', platform: 'PS3|PS4', formats: 'PS3:Physical|PS4:Digital', condition: 'PS3:5', edition_types: 'PS3:collectors' }, 'video_game', scale);
    assert.deepEqual(copies.map((c) => [c.name, c.kinds, c.held, c.condition]), [['PS3', ["Collector's"], 'Physical', '5'], ['PS4', [], 'Digital', undefined]]);
    assert.deepEqual(copies.map(copyState), ['Physical · 5 · New / sealed', 'Digital · No condition noted']);
  });
  it('shows a condition noted for the whole edition once, not as each copy\'s', () => {
    const copies = copiesShown({ id: 'x', platform: 'PS3|Xbox 360', formats: 'Physical', condition: '3', edition_types: 'PS3:collectors|Xbox 360:steelbook' }, 'video_game', scale);
    assert.deepEqual(copies.map(copyName), ["PS3 · Collector's", 'Xbox 360 · Steelbook', 'Whole edition']);
    assert.deepEqual(copies.map(copyState), ['Physical', 'Physical', '3 · Good (light wear)']);
    assert.equal(copies[2]!.whole, true);
    assert.equal(copies[0]!.unnoted, undefined, 'the whole edition has it: not each copy');
  });
  it('gives each copy its own printed title when the copies\' differ (media-shelf ADR-0030)', () => {
    const copies = copiesShown({ id: 'x', original_title: 'The Polar Express', formats: 'Blu-ray', printed_title: 'Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express', condition: 'Blu-ray:4|Blu-ray#2:5' }, 'movie', scale);
    assert.deepEqual(copies.map((c) => [c.name, c.title]), [['Blu-ray', 'Der Polarexpress'], ['Blu-ray #2', 'Polar Express']]);
    const same = copiesShown({ id: 'x', formats: 'DVD|Blu-ray', printed_title: 'Heat', condition: 'DVD:3|Blu-ray:5' }, 'movie', scale);
    assert.deepEqual(same.map((c) => c.title), [undefined, undefined], 'one title for all: none of their own');
  });
});

describe('seenWhen', () => {
  const now = new Date(2026, 11, 11, 20, 30);
  it('says how recent, then the day', () => {
    assert.equal(seenWhen(new Date(2026, 11, 11, 20, 29), now), 'just now');
    assert.equal(seenWhen(new Date(2026, 11, 11, 20, 18), now), '12 min ago');
    assert.equal(seenWhen(new Date(2026, 11, 11, 18, 40), now), 'today at 18:40');
    assert.equal(seenWhen(new Date(2026, 11, 10, 23, 5), now), 'yesterday at 23:05');
    assert.equal(seenWhen(new Date(2026, 10, 2, 9, 0), now), '02/11/2026');
  });
  it('takes yesterday across a month', () => {
    assert.equal(seenWhen(new Date(2026, 10, 30, 22, 0), new Date(2026, 11, 1, 9, 0)), 'yesterday at 22:00');
  });
});

describe('phoneState', () => {
  it('is off, on or paused', () => {
    assert.equal(phoneState(null), 'off');
    assert.equal(phoneState({ on: false, paused: true }), 'off');
    assert.equal(phoneState({ on: true, paused: false }), 'on');
    assert.equal(phoneState({ on: true, paused: true }), 'paused');
  });
});

describe('the review pages (ADR-0035)', () => {
  const entry = (id: string, status: string, more: Record<string, string> = {}) => ({ id, status, ...more });
  it('order the queue by id by default, as the computer does', () => {
    const items = [entry('REV-0003', 'open', { reason: 'needs_check' }), entry('REV-0001', 'open', { reason: 'schema_gap' }), entry('REV-0002', 'resolved', { reason: 'ambiguous' })];
    assert.deepEqual(queueOrdered(items, 'id').map((e) => e.id), ['REV-0001', 'REV-0002', 'REV-0003']);
    assert.deepEqual(queueOrdered(items, 'nonsense').map((e) => e.id), ['REV-0001', 'REV-0002', 'REV-0003']);
    assert.deepEqual(queueOrdered(items, 'newest').map((e) => e.id), ['REV-0003', 'REV-0002', 'REV-0001']);
    assert.deepEqual(queueOrdered(items, 'reason').map((e) => e.id), ['REV-0002', 'REV-0003', 'REV-0001'], 'Ambiguous, Needs check, Schema gap');
    assert.equal(QUEUE_ORDERS[0]!.key, 'id');
  });
  it('name an entry by its description, else its question', () => {
    assert.equal(entryTitle(entry('REV-0001', 'open', { description: 'A box set\nsecond line', question: 'Which?' })), 'A box set');
    assert.equal(entryTitle(entry('REV-0001', 'open', { question: 'Which films?' })), 'Which films?');
    assert.equal(entryTitle(entry('REV-0001', 'open')), 'REV-0001');
    assert.equal(firstLine('x'.repeat(100), 10), `${'x'.repeat(9)}…`);
    assert.equal(entrySub(entry('REV-0001', 'resolved', { reason: 'box_set_contents', media_type: 'movie' }), 2),
      'REV-0001 · Box set contents · Movie · Resolved · 2 photos');
    assert.equal(entrySub(entry('REV-0001', 'open'), 0), 'REV-0001');
    assert.equal(entryValue('reason', 'needs_check'), 'Needs check');
    assert.equal(entryValue('notes', ''), '—');
  });
  it('list the requests as the computer does, or the group and kind asked for', () => {
    const req = (id: string, status: string, created: string, more = {}) =>
      ({ contract: '', id, kind: 'review', status, created, photos: [], entries: [], ...more }) as Request;
    const all = [
      req('REQ-1', 'applied', '2026-12-01T10:00:00Z'), req('REQ-2', 'proposed', '2026-12-02T10:00:00Z'),
      req('REQ-3', 'pending', '2026-12-03T10:00:00Z', { kind: 'catalog' }), req('REQ-4', 'failed', '2026-12-04T10:00:00Z', { superseded_by: 'REQ-3' }),
    ];
    const ids = (groups: { title: string; list: Request[] }[]) => groups.map((g) => `${g.title}: ${g.list.map((r) => r.id).join(' ')}`);
    assert.deepEqual(ids(requestsShown(all)), ['Open: REQ-3 REQ-2', 'History: REQ-4 REQ-1'], 'newest first, open then history');
    assert.deepEqual(ids(requestsShown(all, { show: 'all', kind: '', order: 'oldest' })), ['Open: REQ-2 REQ-3', 'History: REQ-1 REQ-4']);
    assert.deepEqual(ids(requestsShown(all, { show: 'ready', kind: '', order: 'newest' })), ['Ready to decide: REQ-2']);
    assert.deepEqual(ids(requestsShown(all, { show: 'waiting', kind: '', order: 'newest' })), ['Waiting for the reviewer: REQ-3']);
    assert.deepEqual(ids(requestsShown(all, { show: 'history', kind: '', order: 'newest' })), ['History: REQ-4 REQ-1']);
    assert.deepEqual(ids(requestsShown(all, { show: 'all', kind: 'catalog', order: 'newest' })), ['Open: REQ-3', 'History: ']);
    assert.equal(readyCount(all), 1);
    assert.equal(requestTitle(req('REQ-2', 'proposed', '', { proposal: { summary: 'Add a film', operations: [] }, note: 'n' })), 'Add a film');
    assert.equal(requestTitle(req('REQ-2', 'pending', '', { note: 'The back' })), 'The back');
    assert.equal(requestTitle(req('REQ-2', 'pending', '', { kind: 'catalog' })), 'Cataloging request');
    assert.equal(requestSub(req('REQ-2', 'pending', '2026-12-02T10:00:00Z')), 'REQ-2 · Review · 02/12/2026');
    assert.equal(requestStatus(req('REQ-2', 'proposed', '')), 'Proposal ready');
    assert.equal(requestStatus(req('REQ-2', 'proposed', '', { problem: 'bad json' })), 'Unreadable');
  });
  it('order the photos of a folder by when they changed', () => {
    const photo = (name: string, folder: string, modified: string) => ({ name, folder, size: 1, modified });
    const photos = [photo('a.jpg', 'pending', '2026-12-01T10:00:00Z'), photo('b.jpg', 'pending', '2026-12-03T10:00:00Z'),
      photo('c.jpg', 'review', '2026-12-04T10:00:00Z'), photo('d.jpg', 'pending', '2026-12-02T10:00:00Z')];
    assert.deepEqual(newestFirst(photos, 'pending'), ['b.jpg', 'd.jpg', 'a.jpg']);
    assert.deepEqual(newestFirst(photos, 'review/processed'), []);
  });
});

describe('opensInPage', () => {
  const O = 'https://192.168.1.34:8738';
  const link = (pathname: string, more: Partial<{ origin: string; target: string; download: string | null }> = {}) =>
    ({ origin: O, pathname, target: '', download: null, ...more });
  it('draws the page\'s own addresses without leaving it', () => {
    for (const p of ['/', '/review', '/item/movie/MOV-0001', '/photos']) assert.equal(opensInPage(link(p), O), true, p);
  });
  it('lets the browser open files, the API, new tabs and other sites', () => {
    assert.equal(opensInPage(link('/ca.crt', { download: 'media-shelf-ca.crt' }), O), false, 'the authority to install');
    assert.equal(opensInPage(link('/ca.crt'), O), false, 'a file, even without download');
    assert.equal(opensInPage(link('/api/photos/a.jpg'), O), false);
    assert.equal(opensInPage(link('/item/movie/MOV-0001', { target: '_blank' }), O), false);
    assert.equal(opensInPage(link('/', { origin: 'https://example.com' }), O), false);
  });
});
