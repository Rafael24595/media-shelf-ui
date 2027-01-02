// State of a collection's list (ADR-0005): reading and writing it in the URL, which items it
// shows (filters, search, order), paging, and the active-filter chips. No DOM:
// views/collection.ts draws it.

import type { Cover, Item } from './api-types.js';
import { copyFree, lacksCondition } from './copies.js';
import { fold, list } from './dom.js';
import { countriesText } from './countries.js';
import { CONSUMED_LABEL, label, valueLabel } from './labels.js';
import { columns, copiesBy, copiesByFormats, formatField, openEntriesFor, schema } from './model.js';
import { state } from './state.js';
import { printedTitles, shownTitle } from './titles.js';
import { slugOf } from './urls.js';

// ListFilter is one list filter of the URL: the values asked for and whether an item must
// have all of them (otherwise any).
export interface ListFilter {
  values: Set<string>;
  all: boolean;
}

// ListView is the state of a collection's list, as the URL says it (parseView).
export interface ListView {
  q: string;                // what the search box holds
  searchIn: Set<string>;    // columns the search looks in; empty: the usual ones
  consumed: '' | 'true' | 'false';
  reviewed: '' | 'true' | 'false';
  incomplete: boolean;      // only items missing something
  noCondition: boolean;     // only items with a copy that should have a condition and has none
  queued: boolean;          // only items with open review entries
  cover: '' | CoverClass;   // only items with no cover, or a cover of low or good resolution (ADR-0039)
  favorite: boolean;        // only the owner's favourites (ADR-0040)
  lists: Record<string, ListFilter>; // list column -> its filter
  sort: string;             // a tableColumns key
  dir: 1 | -1;
  page: number;             // 0-based
  size: number;             // rows per page
  layout: Layout;           // a table of rows, or a grid of covers (ADR-0048)
}

// CoverClass is what an item's cover is, for the Cover filter (ADR-0039).
export type CoverClass = 'missing' | 'low' | 'good';
const COVER_CLASSES: CoverClass[] = ['missing', 'low', 'good'];
export const COVER_LABELS: Record<CoverClass, string> = { missing: 'missing', low: 'low resolution', good: 'good resolution' };

// coverClass says what a cover is: none, or low resolution when its longer side is under
// lowBelow (a cover whose size could not be read, 0×0, counts as low: it needs a look).
export function coverClass(cover: Cover | undefined, lowBelow: number): CoverClass {
  if (!cover) return 'missing';
  return Math.max(cover.width, cover.height) < lowBelow ? 'low' : 'good';
}

// coverSize is a cover's size as the cover icon's tooltip and the preview say it.
export const coverSize = (c: Cover | undefined): string => (c ? (c.width ? `${c.width} × ${c.height}` : 'unreadable') : '');

// Chip is one active filter: what it shows and how to clear it.
export interface Chip {
  text: string;
  clear: () => void;
}

// List filters (formats, platforms, genres, tags, countries…) accept several values. Within one filter the
// values are combined with OR ("any") or AND ("all"); different filters are combined with AND.
export const LIST_FILTERS: [field: string, title: string][] = [
  ['formats', 'Format'], ['platform', 'Platform'], ['genre', 'Genre'], ['tags', 'Tag'],
  // the people, so that the Taste page can link a creator or an actor to their rows (ADR-0086)
  ['creator', 'Creator'], ['actors', 'Actor'], ['publisher', 'Publisher'],
  ['missing_items', 'Missing'], ['countries', 'Country'],
];

export const PAGE_SIZES = [50, 100, 250, 500];

export const DEFAULT_SIZE = 100;

// fields the search box looks in when none is chosen; the phone's search looks in them too
export const DEFAULT_SEARCH = ['id', 'original_title', 'printed_title', 'creator', 'actors', 'countries', 'tags', 'genre', 'notes'];

// searchText is a field as the search box sees it: countries also by their names (ADR-0020).
// the printed title is searched as the titles of the copies, without their prefixes (media-shelf
// ADR-0030), the countries by their names
export const searchText = (item: Item, field: string): string =>
  field === 'countries' ? countriesText(item[field]) : field === 'printed_title' ? printedTitles(item).join(' ') : item[field] ?? '';

// column types that hold text worth searching (not booleans, numbers or dates)
const SEARCHABLE_TYPES = new Set(['id', 'text', 'list', 'isbn', 'enum']);

// searchFields are the columns of a media type the search can look in, in schema order.
export const searchFields = (media: string): string[] => columns(media).filter((c) => SEARCHABLE_TYPES.has(c.type)).map((c) => c.name);

// searchPlaceholder says where the search box looks: the usual fields, every one, or the
// chosen ones.
export function searchPlaceholder(media: string, vs: ListView): string {
  if (!vs.searchIn.size) return searchFields(media).includes('actors') ? 'Search title, creator, actor, country, tag…' : 'Search title, creator, country, tag…';
  if (vs.searchIn.size === searchFields(media).length) return 'Search every field…';
  return `Search in ${[...vs.searchIn].map((f) => label(media, f)).join(', ')}…`;
}

// searchedFields are the columns the search looks in: those chosen, or the usual ones.
export function searchedFields(media: string, vs: ListView): string[] {
  if (vs.searchIn.size) return [...vs.searchIn];
  const available = new Set(searchFields(media));
  return DEFAULT_SEARCH.filter((f) => available.has(f));
}

// tableColumns are the list columns; their keys are also the valid values of ?sort=.
export function tableColumns(media: string): [key: string, title: string][] {
  const format = formatField(media);
  return [
    ['id', 'Id'], ['printed_title', 'Title'], ['creator', label(media, 'creator')], ['release_date', 'Year'],
    [format, format === 'formats' ? 'Formats' : 'Platform'], ['consumed', CONSUMED_LABEL[media] || 'Consumed'],
    ['reviewed', 'Rev.'],
  ];
}

// DATED are the columns sorted by that are not the table's (media-shelf ADR-0032, ADR-0063):
// when an item was added and when it was last consumed; an item without one goes last.
const DATED = ['created', 'consumed_on'];

// sortColumns are what a media type's list sorts by: the table's columns, by a click on their
// heads, and the dates, by the order menu only, so the table is no wider; data at an older
// schema have no dates.
export function sortColumns(media: string): [key: string, title: string][] {
  const has = new Set(columns(media).map((c) => c.name));
  return [...tableColumns(media), ...DATED.filter((c) => has.has(c)).map((c): [string, string] => [c, label(media, c)])];
}

// hasFavorites tells whether a media type's rows can be favourites (media-shelf ADR-0028):
// data at an older schema have no such column.
export const hasFavorites = (media: string): boolean => columns(media).some((c) => c.name === 'favorite');

// IN_PANEL are the list filters shown under More filters, not in the toolbar (ADR-0039).
export const IN_PANEL = new Set(['genre', 'tags', 'creator', 'actors', 'publisher', 'missing_items', 'countries']);

// moreInUse counts the filters of the More filters panel that are in use, for its button.
export function moreInUse(vs: ListView): number {
  const lists = Object.entries(vs.lists).filter(([f, l]) => IN_PANEL.has(f) && l.values.size).length;
  return lists + [vs.cover, vs.incomplete, vs.noCondition, vs.queued].filter(Boolean).length;
}

// listFields are the list filters that apply to a media type (it has the column).
export function listFields(media: string): [field: string, title: string][] {
  const names = new Set(columns(media).map((c) => c.name));
  return LIST_FILTERS.filter(([f]) => names.has(f));
}

// Layout is how a list is drawn: a table of rows, or a grid of covers (ADR-0048).
export type Layout = 'list' | 'covers';

// parseView reads the list state from the URL query; anything missing or invalid takes its
// default. List filter values are kept even if no row has them, so the chip shows why the
// list is empty instead of the filter silently disappearing.
//   q, in=<column> (repeatable: where q looks), consumed=true|false, reviewed=true|false,
//   incomplete=1, nocondition=1, queued=1, cover=missing|low|good, favorite=1,
//   <field>=value (repeatable) and <field>_match=all for formats, platform, genre, tags,
//   creator, actors, publisher, missing_items, countries (codes);
//   sort=<column>, order=desc, page=N (1-based), size=N,
//   view=covers
export function parseView(media: string, params: URLSearchParams): ListView {
  const bool = (k: string): ListView['consumed'] => { const v = params.get(k); return v === 'true' || v === 'false' ? v : ''; };
  const posInt = (k: string): number => { const n = Number(params.get(k)); return Number.isInteger(n) && n > 0 ? n : 0; };
  const vs: ListView = {
    q: params.get('q') || '', searchIn: new Set(params.getAll('in').filter((f) => searchFields(media).includes(f))),
    consumed: bool('consumed'), reviewed: bool('reviewed'),
    incomplete: params.get('incomplete') === '1', noCondition: params.get('nocondition') === '1', queued: params.get('queued') === '1',
    cover: COVER_CLASSES.find((c) => c === params.get('cover')) ?? '', favorite: params.get('favorite') === '1',
    lists: {}, sort: 'id', dir: params.get('order') === 'desc' ? -1 : 1,
    page: Math.max(0, posInt('page') - 1), size: posInt('size') || DEFAULT_SIZE,
    layout: params.get('view') === 'covers' ? 'covers' : 'list',
  };
  for (const [field] of listFields(media)) {
    vs.lists[field] = { values: new Set(params.getAll(field).filter(Boolean)), all: params.get(field + '_match') === 'all' };
  }
  const sort = params.get('sort');
  if (sort && sortColumns(media).some(([k]) => k === sort)) vs.sort = sort;
  return vs;
}

// viewQuery writes the list state as a query string, leaving out default values.
export function viewQuery(media: string, vs: ListView): string {
  const p = new URLSearchParams();
  if (vs.q) p.set('q', vs.q);
  for (const f of vs.searchIn) p.append('in', f);
  if (vs.consumed) p.set('consumed', vs.consumed);
  if (vs.reviewed) p.set('reviewed', vs.reviewed);
  if (vs.incomplete) p.set('incomplete', '1');
  if (vs.noCondition) p.set('nocondition', '1');
  if (vs.queued) p.set('queued', '1');
  if (vs.cover) p.set('cover', vs.cover);
  if (vs.favorite) p.set('favorite', '1');
  for (const [field] of listFields(media)) {
    const f = vs.lists[field];
    if (!f || !f.values.size) continue;
    for (const v of f.values) p.append(field, v);
    if (f.all) p.set(field + '_match', 'all');
  }
  if (vs.sort !== 'id') p.set('sort', vs.sort);
  if (vs.dir < 0) p.set('order', 'desc');
  if (vs.page > 0) p.set('page', String(vs.page + 1));
  if (vs.size !== DEFAULT_SIZE) p.set('size', String(vs.size));
  if (vs.layout === 'covers') p.set('view', 'covers');
  const s = p.toString();
  return s ? '?' + s : '';
}

// viewState is the list state of a media type, from the URL of the last time it was shown.
export function viewState(media: string): ListView {
  return (state.view[media] ??= parseView(media, new URLSearchParams()));
}

// selection is the set of ids ticked in a media type's list (not part of the URL).
export function selection(media: string): Set<string> {
  return (state.selected[media] ??= new Set());
}

// matches tells whether an item passes the filters and search of vs; searched are the fields
// the search looks in (searchedFields), inQueue(id) tells whether it has open review entries
// coverOf(id) what its cover is and noCondition(item) whether it lacks a condition.
export function matches(item: Item, vs: ListView, searched: string[], inQueue: (id: string) => boolean, coverOf: (id: string) => CoverClass = () => 'missing', noCondition: (item: Item) => boolean = () => false): boolean {
  const q = fold(vs.q.trim());
  if (q && !fold(searched.map((f) => searchText(item, f)).join(' ')).includes(q)) return false;
  if (vs.consumed && item.consumed !== vs.consumed) return false;
  if (vs.reviewed && item.reviewed !== vs.reviewed) return false;
  if (vs.incomplete && !item.missing_items) return false;
  if (vs.noCondition && !noCondition(item)) return false;
  if (vs.queued && !inQueue(item.id)) return false;
  if (vs.cover && coverOf(item.id) !== vs.cover) return false;
  if (vs.favorite && item.favorite !== 'true') return false;
  for (const [field, f] of Object.entries(vs.lists)) {
    if (!f.values.size) continue;
    // a missing item counts whatever its copy, and a game's format whatever its platform
    // (media-shelf ADR-0022, ADR-0024)
    const have = new Set(copyFree(field, item[field]));
    const hits = [...f.values].filter((v) => have.has(v)).length;
    if (f.all ? hits !== f.values.size : hits === 0) return false;
  }
  return true;
}

// sortItems returns a sorted copy: dates as written (they sort as text), everything else
// without accents or case; dir is 1 (ascending) or -1.
// The title column sorts by the title a row is shown by (media-shelf ADR-0030).
export function sortItems(items: Item[], key: string, dir: 1 | -1): Item[] {
  const value = key === 'release_date' ? (it: Item) => it[key] || ''
    : key === 'printed_title' ? (it: Item) => fold(shownTitle(it)) : (it: Item) => fold(it[key]);
  const last = DATED.includes(key); // undated last, either way
  return items.slice().sort((a, b) => {
    const x = value(a), y = value(b);
    if (last && !x !== !y) return x ? -1 : 1;
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
}

// conditionCheck tells, for a media type, whether an item has a copy that should have a
// condition and has none (copies held only digitally have none, media-shelf ADR-0029).
export function conditionCheck(media: string): (item: Item) => boolean {
  const byFormats = copiesByFormats(media);
  const digital = (schema().vocabularies.digital_formats ?? []) as string[];
  const unit = copiesBy(media);
  return (item) => lacksCondition(list(item[unit]), { condition: item.condition, missing_items: item.missing_items, edition_types: item.edition_types, formats: item.formats }, byFormats, digital);
}

// filtered gives the items of a media type that the list shows, in its order.
export function filtered(media: string): Item[] {
  const vs = viewState(media);
  const inQueue = (id: string) => openEntriesFor(id).length > 0;
  const searched = searchedFields(media, vs);
  const covers = state.covers?.covers ?? {};
  const coverOf = (id: string) => coverClass(covers[id], state.covers?.low_below ?? 0);
  const noCondition = conditionCheck(media);
  return sortItems((state.data[media]?.items ?? []).filter((it) => matches(it, vs, searched, inQueue, coverOf, noCondition)), vs.sort, vs.dir);
}

// paging works out the pages for total rows: their number (at least one), the current page
// (kept inside them) and the 1-based range of rows it shows (from > to when there are none).
export function paging(total: number, page: number, size: number): { pages: number; page: number; from: number; to: number } {
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(page, pages - 1);
  return { pages, page: current, from: current * size + 1, to: Math.min(total, (current + 1) * size) };
}

// pageSizes are the choices of the page-size selector: the usual ones, plus the current size
// when it came from the URL.
export const pageSizes = (size: number): number[] => (PAGE_SIZES.includes(size) ? PAGE_SIZES : [...PAGE_SIZES, size].sort((a, b) => a - b));

// pageOf is the page that holds the item, or -1 when the list does not show it.
export function pageOf(rows: Item[], id: string, size: number): number {
  const idx = rows.findIndex((it) => it.id === id);
  return idx < 0 ? -1 : Math.floor(idx / size);
}

// activeFilters describes the filters in use, one chip each: its text and how to clear it.
export function activeFilters(media: string, vs: ListView): Chip[] {
  const chips: Chip[] = [];
  const yesNo = (v: string) => (v === 'true' ? 'yes' : 'no');
  if (vs.q) {
    const where = vs.searchIn.size ? ` in ${[...vs.searchIn].map((f) => label(media, f)).join(', ')}` : '';
    chips.push({ text: `“${vs.q}”${where}`, clear: () => { vs.q = ''; vs.searchIn.clear(); } });
  }
  if (vs.favorite) chips.push({ text: 'Favourites', clear: () => (vs.favorite = false) });
  if (vs.consumed) chips.push({ text: `${CONSUMED_LABEL[media]}: ${yesNo(vs.consumed)}`, clear: () => (vs.consumed = '') });
  if (vs.reviewed) chips.push({ text: `Reviewed: ${yesNo(vs.reviewed)}`, clear: () => (vs.reviewed = '') });
  for (const [field, title] of listFields(media)) {
    const f = vs.lists[field];
    if (!f?.values.size) continue;
    const values = [...f.values].map((v) => valueLabel(field, v)).join(f.all ? ' and ' : ' or ');
    chips.push({ text: `${title}: ${values}`, clear: () => { f.values.clear(); f.all = false; } });
  }
  if (vs.incomplete) chips.push({ text: 'Incomplete', clear: () => (vs.incomplete = false) });
  if (vs.noCondition) chips.push({ text: 'No condition', clear: () => (vs.noCondition = false) });
  if (vs.queued) chips.push({ text: 'In the queue', clear: () => (vs.queued = false) });
  if (vs.cover) chips.push({ text: `Cover: ${COVER_LABELS[vs.cover]}`, clear: () => (vs.cover = '') });
  return chips;
}

// clearFilters removes every filter and the search (with the fields it looks in); order, page
// size and layout stay.
export function clearFilters(vs: ListView): void {
  vs.searchIn.clear();
  Object.assign(vs, { q: '', consumed: '', reviewed: '', queued: false, incomplete: false, noCondition: false, cover: '', favorite: false });
  for (const f of Object.values(vs.lists)) { f.values.clear(); f.all = false; }
}

// titleHead and titleLast split a title before its last word (titleHead keeps the space),
// for the table to keep the last word with the cover icon.
const lastSpace = (t: string): number => t.trimEnd().lastIndexOf(' ');
export const titleHead = (t = ''): string => t.slice(0, lastSpace(t) + 1);
export const titleLast = (t = ''): string => t.slice(lastSpace(t) + 1);

// viewHref is a collection's view with only these settings (ADR-0005 URLs), discarding the
// filters used before in it.
export const viewHref = (m: string, params: Partial<ListView> = {}): string =>
  `/${slugOf(m)}${viewQuery(m, Object.assign(parseView(m, new URLSearchParams()), params))}`;

// filterHref is a collection's view with one list column filtered to one value.
export const filterHref = (m: string, field: string, value: string): string =>
  viewHref(m, { lists: { [field]: { values: new Set([value]), all: false } } });
