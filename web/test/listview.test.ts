import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import {
  activeFilters, clearFilters, coverClass, hasFavorites, titleHead, titleLast, coverSize, DEFAULT_SIZE, filtered, listFields, matches, moreInUse, pageOf, pageSizes, paging,
  parseView, searchedFields, searchFields, searchPlaceholder, selection, sortItems, tableColumns, viewQuery, viewState,
} from '../src/core/listview.js';
import { state } from '../src/core/state.js';
import { items, resetState, testSchema } from './fixture.js';
import type { Item } from '../src/core/api-types.js';

beforeEach(() => resetState());

const view = (media: string, query = '') => parseView(media, new URLSearchParams(query));
const never = (_id: string) => false;

describe('tableColumns', () => {
  it('shows formats for a media type without platforms', () => {
    assert.deepEqual(tableColumns('movie').map(([k]) => k), ['id', 'printed_title', 'creator', 'release_date', 'formats', 'consumed', 'reviewed']);
  });
  it('shows the platform instead for video games', () => {
    const cols = new Map(tableColumns('video_game'));
    assert.equal(cols.get('platform'), 'Platform');
    assert.ok(!cols.has('formats'));
  });
  it('names the creator and consumed columns for the media type', () => {
    const cols = new Map(tableColumns('book'));
    assert.equal(cols.get('creator'), 'Author');
    assert.equal(cols.get('consumed'), 'Read');
  });
});

describe('listFields', () => {
  it('only gives the filters whose column the media type has', () => {
    assert.deepEqual(listFields('movie').map(([f]) => f), ['formats', 'genre', 'tags', 'creator', 'actors', 'missing_items', 'countries']);
    assert.deepEqual(listFields('video_game').map(([f]) => f), ['formats', 'platform', 'genre', 'tags', 'creator', 'missing_items', 'countries']);
  });
});

describe('searchFields and searchedFields', () => {
  it('offer the text columns of the media type, in schema order', () => {
    assert.deepEqual(searchFields('movie'), ['id', 'original_title', 'printed_title', 'genre', 'creator', 'formats', 'missing_items', 'tags', 'notes', 'countries', 'actors']);
    assert.ok(searchFields('video_game').includes('platform'));
  });
  it('search the usual fields the media type has, or the chosen ones', () => {
    assert.deepEqual(searchedFields('movie', view('movie')), ['id', 'original_title', 'printed_title', 'creator', 'actors', 'countries', 'tags', 'genre', 'notes']);
    assert.ok(!searchedFields('book', view('book')).includes('actors'), 'books have no cast');
  });
  it('leave out usual fields the media type does not have', () => {
    const schema = testSchema();
    schema.core_columns = schema.core_columns.filter((c) => c.name !== 'creator' && c.name !== 'notes');
    resetState({ schema });
    assert.deepEqual(searchedFields('movie', view('movie')), ['id', 'original_title', 'printed_title', 'actors', 'countries', 'tags', 'genre']);
    assert.deepEqual(searchedFields('movie', view('movie', 'in=tags&in=id')), ['tags', 'id']);
  });
});

describe('searchPlaceholder', () => {
  it('says where the search looks', () => {
    assert.equal(searchPlaceholder('movie', view('movie')), 'Search title, creator, actor, country, tag…');
    assert.equal(searchPlaceholder('book', view('book')), 'Search title, creator, country, tag…', 'books have no cast');
    assert.equal(searchPlaceholder('movie', view('movie', 'in=tags&in=original_title')), 'Search in Tags, Original title…');
    const every = searchFields('movie').map((f) => 'in=' + f).join('&');
    assert.equal(searchPlaceholder('movie', view('movie', every)), 'Search every field…');
  });
});

describe('parseView', () => {
  it('takes the defaults from an empty query', () => {
    const vs = view('movie');
    assert.deepEqual(
      { q: vs.q, consumed: vs.consumed, reviewed: vs.reviewed, incomplete: vs.incomplete, queued: vs.queued, sort: vs.sort, dir: vs.dir, page: vs.page, size: vs.size },
      { q: '', consumed: '', reviewed: '', incomplete: false, queued: false, sort: 'id', dir: 1, page: 0, size: DEFAULT_SIZE },
    );
    assert.deepEqual(Object.keys(vs.lists), ['formats', 'genre', 'tags', 'creator', 'actors', 'missing_items', 'countries']);
  });
  it('filters by a person exactly, as the Taste page links (ADR-0086)', () => {
    const vs = view('movie', 'actors=Robin%20Williams&creator=Chris%20Columbus');
    assert.deepEqual([...vs.lists.actors!.values], ['Robin Williams']);
    assert.deepEqual([...vs.lists.creator!.values], ['Chris Columbus']);
    assert.ok(viewQuery('movie', vs).includes('actors=Robin+Williams'));
  });
  it('reads every parameter', () => {
    const vs = view('movie', 'q=alien&consumed=true&reviewed=false&incomplete=1&queued=1&genre=Drama&genre=Horror&genre_match=all&sort=release_date&order=desc&page=3&size=50');
    assert.equal(vs.q, 'alien');
    assert.equal(vs.consumed, 'true');
    assert.equal(vs.reviewed, 'false');
    assert.equal(vs.incomplete, true);
    assert.equal(vs.queued, true);
    assert.deepEqual([...vs.lists.genre!.values], ['Drama', 'Horror']);
    assert.equal(vs.lists.genre!.all, true);
    assert.deepEqual([vs.sort, vs.dir, vs.page, vs.size], ['release_date', -1, 2, 50]);
  });
  it('ignores invalid values', () => {
    const vs = view('movie', 'consumed=yes&incomplete=true&sort=notes&page=-2&size=abc&genre=&in=consumed&in=nope');
    assert.deepEqual([vs.consumed, vs.incomplete, vs.sort, vs.page, vs.size], ['', false, 'id', 0, DEFAULT_SIZE]);
    assert.equal(vs.searchIn.size, 0);
    assert.equal(vs.lists.genre!.values.size, 0);
  });
  it('ignores the filters of other media types', () => {
    assert.equal(view('movie', 'platform=PS2').lists.platform, undefined);
  });
  it('accepts a page size outside the usual ones', () => assert.equal(view('movie', 'size=30').size, 30));
});

describe('viewQuery', () => {
  it('writes nothing for the defaults', () => assert.equal(viewQuery('movie', view('movie')), ''));
  it('writes back what parseView read', () => {
    const query = '?q=alien&in=original_title&in=tags&consumed=true&reviewed=false&incomplete=1&queued=1&genre=Drama&genre=Horror&genre_match=all&sort=release_date&order=desc&page=3&size=50';
    assert.equal(viewQuery('movie', view('movie', query)), query);
  });
  it('leaves out a list filter without values, and its match mode', () => {
    const vs = view('movie');
    vs.lists.genre!.all = true;
    assert.equal(viewQuery('movie', vs), '');
  });
  it('encodes values', () => {
    const vs = view('movie');
    vs.q = 'a&b c';
    assert.equal(viewQuery('movie', vs), '?q=a%26b+c');
  });
});

describe('viewState and selection', () => {
  it('start empty and keep their state per media type', () => {
    viewState('movie').q = 'x';
    selection('movie').add('MOV-0001');
    assert.equal(viewState('movie').q, 'x');
    assert.equal(viewState('book').q, '');
    assert.deepEqual([...selection('movie')], ['MOV-0001']);
    assert.equal(selection('book').size, 0);
  });
});

describe('matches', () => {
  const item = {
    id: 'MOV-0001', original_title: 'Alien', printed_title: 'Alien: edición especial', creator: 'Ridley Scott',
    genre: 'Horror|Sci-Fi', tags: 'clásico', notes: '', consumed: 'true', reviewed: 'false', missing_items: 'box', formats: 'DVD',
  };
  const check = (query: string, inQueue: (id: string) => boolean = never) => {
    const vs = view('movie', query);
    return matches(item, vs, searchedFields('movie', vs), inQueue);
  };

  it('accepts everything without filters', () => assert.ok(check('')));
  it('searches several fields, without accents or case', () => {
    assert.ok(check('q=RIDLEY'));
    assert.ok(check('q=clasico'));
    assert.ok(check('q=mov-0001'));
    assert.ok(check('q=  alien  '));
    assert.ok(!check('q=aliens'));
  });
  it('searches only the chosen fields', () => {
    assert.ok(check('q=ridley&in=creator'));
    assert.ok(!check('q=ridley&in=tags&in=original_title'));
    assert.ok(check('q=clasico&in=tags&in=original_title'));
  });
  it('does not search fields outside the usual ones unless chosen', () => {
    const withSynopsis = { ...item, synopsis: 'nave espacial' };
    const vs = (query: string) => view('movie', query);
    assert.ok(!matches(withSynopsis, vs('q=nave'), searchedFields('movie', vs('q=nave')), never));
    // synopsis is not a column of the test schema's movies: it cannot be chosen
    assert.equal(vs('q=nave&in=synopsis').searchIn.size, 0);
  });
  it('filters by consumed and reviewed', () => {
    assert.ok(check('consumed=true'));
    assert.ok(!check('consumed=false'));
    assert.ok(check('reviewed=false'));
    assert.ok(!check('reviewed=true'));
  });
  it('filters incomplete items', () => {
    assert.ok(check('incomplete=1'));
    const vs = view('movie', 'incomplete=1');
    assert.ok(!matches({ ...item, missing_items: '' }, vs, searchedFields('movie', vs), never));
  });
  it('reads and writes the layout, and keeps it when the filters are cleared (ADR-0048)', () => {
    assert.equal(view('movie', '').layout, 'list');
    const vs = view('movie', 'view=covers&reviewed=true');
    assert.equal(vs.layout, 'covers');
    assert.equal(viewQuery('movie', vs), '?reviewed=true&view=covers');
    clearFilters(vs);
    assert.equal(viewQuery('movie', vs), '?view=covers', 'not a filter');
    assert.equal(view('movie', 'view=grid').layout, 'list', 'anything else is the table');
  });
  it('filters items without a condition, and writes the filter in the URL', () => {
    const vs = view('movie', 'nocondition=1');
    assert.ok(vs.noCondition);
    assert.ok(matches(item, vs, searchedFields('movie', vs), never, undefined, () => true));
    assert.ok(!matches(item, vs, searchedFields('movie', vs), never, undefined, () => false));
    assert.ok(matches(item, view('movie', ''), searchedFields('movie', vs), never, undefined, () => false), 'off, it lets everything through');
    assert.equal(viewQuery('movie', vs), '?nocondition=1');
    assert.equal(moreInUse(vs), 1);
    assert.deepEqual(activeFilters('movie', vs).map((c) => c.text), ['No condition']);
  });
  it('finds a missing item whatever its copy (media-shelf ADR-0022)', () => {
    const vs = view('movie', 'missing_items=slipcover');
    const split = { ...item, formats: 'DVD|Blu-ray', missing_items: 'Blu-ray:slipcover|DVD:box' };
    assert.ok(matches(split, vs, searchedFields('movie', vs), never));
    assert.ok(!matches({ ...split, missing_items: 'DVD:box' }, vs, searchedFields('movie', vs), never));
  });
  it('asks whether the item is in the review queue', () => {
    assert.ok(!check('queued=1'));
    assert.ok(check('queued=1', (id) => id === 'MOV-0001'));
  });
  it('needs any of the values of a list filter, or all of them with _match=all', () => {
    assert.ok(check('genre=Horror&genre=Drama'));
    assert.ok(!check('genre=Horror&genre=Drama&genre_match=all'));
    assert.ok(check('genre=Horror&genre=Sci-Fi&genre_match=all'));
    assert.ok(!check('genre=Drama'));
  });
  it('combines different filters with and', () => {
    assert.ok(check('genre=Horror&formats=DVD'));
    assert.ok(!check('genre=Horror&formats=Blu-ray'));
  });
});

describe('sortItems', () => {
  const rows = [{ id: 'B', t: 'Ébano' }, { id: 'A', t: 'zeta' }, { id: 'C', t: 'abeja' }];
  it('sorts text without accents or case', () => {
    assert.deepEqual(sortItems(rows, 't', 1).map((r) => r.id), ['C', 'B', 'A']);
    assert.deepEqual(sortItems(rows, 't', -1).map((r) => r.id), ['A', 'B', 'C']);
  });
  it('sorts dates as written, missing ones first', () => {
    const dated: Item[] = [{ id: '1', release_date: '2001-05-01' }, { id: '2' }, { id: '3', release_date: '1999' }];
    assert.deepEqual(sortItems(dated, 'release_date', 1).map((r) => r.id), ['2', '3', '1']);
  });
  it('sorts when an item was added or consumed, the undated last either way (ADR-0063)', () => {
    const dated: Item[] = [{ id: '1', consumed_on: '2025-06' }, { id: '2' }, { id: '3', consumed_on: '2026' }, { id: '4', consumed_on: '2025-06-14' }];
    assert.deepEqual(sortItems(dated, 'consumed_on', 1).map((r) => r.id), ['1', '4', '3', '2']);
    assert.deepEqual(sortItems(dated, 'consumed_on', -1).map((r) => r.id), ['3', '4', '1', '2'], 'the last consumed first, the undated still last');
    const added: Item[] = [{ id: '1', created: '2026-11-16' }, { id: '2' }, { id: '3', created: '2026-12-09' }];
    assert.deepEqual(sortItems(added, 'created', -1).map((r) => r.id), ['3', '1', '2']);
  });
  it('keeps the order of equal values and does not change the input', () => {
    const same = [{ id: '1', t: 'x' }, { id: '2', t: 'X' }];
    assert.deepEqual(sortItems(same, 't', 1).map((r) => r.id), ['1', '2']);
    sortItems(rows, 't', 1);
    assert.deepEqual(rows.map((r) => r.id), ['B', 'A', 'C']);
  });
});

describe('filtered', () => {
  it('applies the list state of the media type and its order', () => {
    resetState({
      data: { movie: items({ id: 'MOV-0002', consumed: 'true' }, { id: 'MOV-0001', consumed: 'true' }, { id: 'MOV-0003', consumed: 'false' }) },
      queue: items({ status: 'open', related_ids: 'MOV-0002' }),
    });
    state.view.movie = view('movie', 'consumed=true');
    assert.deepEqual(filtered('movie').map((r) => r.id), ['MOV-0001', 'MOV-0002']);
    state.view.movie = view('movie', 'queued=1');
    assert.deepEqual(filtered('movie').map((r) => r.id), ['MOV-0002']);
  });
});

describe('paging', () => {
  it('splits rows into pages and gives the range shown', () => {
    assert.deepEqual(paging(250, 1, 100), { pages: 3, page: 1, from: 101, to: 200 });
    assert.deepEqual(paging(250, 2, 100), { pages: 3, page: 2, from: 201, to: 250 });
  });
  it('keeps the page inside the pages there are', () => assert.equal(paging(30, 5, 10).page, 2));
  it('has one empty page without rows', () => assert.deepEqual(paging(0, 3, 100), { pages: 1, page: 0, from: 1, to: 0 }));
});

describe('pageSizes', () => {
  it('offers the usual sizes', () => assert.deepEqual(pageSizes(100), [50, 100, 250, 500]));
  it('adds a size that came from the URL, in order', () => assert.deepEqual(pageSizes(30), [30, 50, 100, 250, 500]));
});

describe('pageOf', () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ id: `ID-${i}` }));
  it('finds the page of an item', () => {
    assert.equal(pageOf(rows, 'ID-0', 10), 0);
    assert.equal(pageOf(rows, 'ID-19', 10), 1);
    assert.equal(pageOf(rows, 'ID-20', 10), 2);
  });
  it('is -1 for an item the list does not show', () => assert.equal(pageOf(rows, 'ID-99', 10), -1));
});

describe('activeFilters', () => {
  it('describes no filter by default', () => assert.deepEqual(activeFilters('movie', view('movie')), []));
  it('describes every filter in use, in order', () => {
    const vs = view('movie', 'q=alien&consumed=true&reviewed=false&genre=Drama&genre=Horror&missing_items=box&missing_items=disc&missing_items_match=all&incomplete=1&queued=1');
    assert.deepEqual(activeFilters('movie', vs).map((c) => c.text), [
      '“alien”', 'Watched: yes', 'Reviewed: no', 'Genre: Drama or Horror', 'Missing: box and disc', 'Incomplete', 'In the queue',
    ]);
  });
  it('says where the search looks when fields were chosen', () => {
    assert.deepEqual(activeFilters('movie', view('movie', 'q=alien&in=original_title&in=tags')).map((c) => c.text), ['“alien” in Original title, Tags']);
  });
  it('clears the search with the fields it looks in', () => {
    const vs = view('movie', 'q=alien&in=tags');
    activeFilters('movie', vs)[0]!.clear();
    assert.equal(viewQuery('movie', vs), '');
  });
  it('clears its own filter only', () => {
    const vs = view('movie', 'q=alien&genre=Drama&genre_match=all&consumed=true');
    const chips = activeFilters('movie', vs);
    chips.find((c) => c.text.startsWith('Genre'))!.clear();
    assert.equal(vs.lists.genre!.values.size, 0);
    assert.equal(vs.lists.genre!.all, false);
    assert.equal(vs.q, 'alien');
    chips[0]!.clear();
    assert.equal(viewQuery('movie', vs), '?consumed=true');
  });
});

describe('clearFilters', () => {
  it('removes filters and search but keeps the order and page size', () => {
    const vs = view('movie', 'q=x&in=tags&consumed=true&reviewed=true&incomplete=1&queued=1&genre=Drama&genre_match=all&sort=release_date&order=desc&size=50');
    clearFilters(vs);
    assert.equal(viewQuery('movie', vs), '?sort=release_date&order=desc&size=50');
  });
});

describe('countries (ADR-0020)', () => {
  const rows = () => items(
    { id: 'MOV-0001', printed_title: 'El día de la bestia', countries: 'ES' },
    { id: 'MOV-0002', printed_title: 'El laberinto del fauno', countries: 'MX|ES' },
    { id: 'MOV-0003', printed_title: 'Alien', countries: 'US|GB' },
  );
  it('are found by code or by name in the search box', () => {
    resetState({ data: { movie: rows() } });
    const found = (q: string) => state.data.movie!.items
      .filter((it) => matches(it, view('movie', 'q=' + encodeURIComponent(q)), searchedFields('movie', view('movie')), () => false)).map((it) => it.id);
    assert.deepEqual(found('méxico'), ['MOV-0002']);
    assert.deepEqual(found('United Kingdom'), ['MOV-0003']);
    assert.deepEqual(found('Reino Unido'), ['MOV-0003'], 'by its Spanish name too');
    assert.deepEqual(found('espana'), ['MOV-0001', 'MOV-0002']);
  });
  it('filter by code, any or all of them, and say so by name', () => {
    resetState({ data: { movie: rows() } });
    const ids = (q: string) => state.data.movie!.items.filter((it) => matches(it, view('movie', q), [], () => false)).map((it) => it.id);
    assert.deepEqual(ids('countries=ES'), ['MOV-0001', 'MOV-0002']);
    assert.deepEqual(ids('countries=ES&countries=MX&countries_match=all'), ['MOV-0002']);
    assert.deepEqual(activeFilters('movie', view('movie', 'countries=MX&countries=ES')).map((c) => c.text), ['Country: Mexico or Spain']);
    assert.equal(viewQuery('movie', view('movie', 'countries=GB')), '?countries=GB', 'the URL keeps codes');
  });
});

describe('the Cover filter (ADR-0039)', () => {
  const covers = {
    'MOV-0001': { name: 'cover.jpg', width: 300, height: 450 },
    'MOV-0002': { name: 'cover.webp', width: 1400, height: 2100 },
    'MOV-0004': { name: 'cover.png', width: 0, height: 0 },
  };
  const data = () => ({ movie: items({ id: 'MOV-0001' }, { id: 'MOV-0002' }, { id: 'MOV-0003' }, { id: 'MOV-0004' }) });
  it('classes a cover by its longer side, an unreadable one as low', () => {
    assert.equal(coverClass(undefined, 1000), 'missing');
    assert.equal(coverClass(covers['MOV-0001'], 1000), 'low');
    assert.equal(coverClass({ name: 'c', width: 1000, height: 600 }, 1000), 'good');
    assert.equal(coverClass(covers['MOV-0004'], 1000), 'low');
    assert.equal(coverSize(covers['MOV-0001']), '300 × 450');
    assert.equal(coverSize(covers['MOV-0004']), 'unreadable');
    assert.equal(coverSize(undefined), '');
  });
  it('keeps the items with that kind of cover', () => {
    resetState({ data: data(), covers: { low_below: 1000, covers } });
    for (const [cover, ids] of [['missing', ['MOV-0003']], ['low', ['MOV-0001', 'MOV-0004']], ['good', ['MOV-0002']]] as const) {
      state.view.movie = view('movie', 'cover=' + cover);
      assert.deepEqual(filtered('movie').map((r) => r.id), ids, cover);
    }
  });
  it('reads and writes the URL, and clears with its chip', () => {
    const vs = view('movie', 'cover=low');
    assert.equal(viewQuery('movie', vs), '?cover=low');
    assert.equal(view('movie', 'cover=blurry').cover, '');
    activeFilters('movie', vs).find((c) => c.text === 'Cover: low resolution')!.clear();
    assert.equal(viewQuery('movie', vs), '');
    const all = view('movie', 'cover=good&q=x');
    clearFilters(all);
    assert.equal(viewQuery('movie', all), '');
  });
});

describe('moreInUse', () => {
  it('counts the filters of the panel only', () => {
    assert.equal(moreInUse(view('movie', 'consumed=true&reviewed=false&q=x')), 0);
    assert.equal(moreInUse(view('movie', 'genre=Drama&cover=missing&tags=a&countries=ES&incomplete=1&queued=1')), 6);
  });
});

describe('the Favourites filter (ADR-0040)', () => {
  it('keeps the favourites, reads and writes the URL and clears with its chip', () => {
    resetState({ data: { movie: items({ id: 'MOV-0001', favorite: 'true' }, { id: 'MOV-0002', favorite: '' }, { id: 'MOV-0003' }) } });
    state.view.movie = view('movie', 'favorite=1');
    assert.deepEqual(filtered('movie').map((r) => r.id), ['MOV-0001']);
    const vs = view('movie', 'favorite=1&consumed=true');
    assert.equal(viewQuery('movie', vs), '?consumed=true&favorite=1');
    assert.equal(moreInUse(vs), 0, 'it is in the toolbar, not in the panel');
    assert.deepEqual(activeFilters('movie', vs).map((c) => c.text), ['Favourites', 'Watched: yes']);
    activeFilters('movie', vs)[0]!.clear();
    assert.equal(viewQuery('movie', vs), '?consumed=true');
    clearFilters(view('movie', 'favorite=1'));
  });
  it('is offered only when the schema has the column', () => {
    assert.equal(hasFavorites('movie'), true);
    const sch = state.schema!;
    sch.core_columns = sch.core_columns.filter((c) => c.name !== 'favorite');
    assert.equal(hasFavorites('movie'), false);
  });
});

describe('titleHead and titleLast', () => {
  it('split a title before its last word', () => {
    assert.deepEqual([titleHead('Descubriendo a Forrester'), titleLast('Descubriendo a Forrester')], ['Descubriendo a ', 'Forrester']);
    assert.deepEqual([titleHead('Alien'), titleLast('Alien')], ['', 'Alien']);
    assert.deepEqual([titleHead(''), titleLast(undefined)], ['', '']);
  });
});
