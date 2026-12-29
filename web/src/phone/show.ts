// The phone's page without the DOM (ADR-0033): finding titles across the collections and the
// wishlist, and how a record's values read.

import type { Column, Item } from '../core/api-types.js';
import { copyLabel, heldIn, readCopies, spreadsWhole } from '../core/copies.js';
import { list } from '../core/dom.js';
import { label, valueLabel } from '../core/labels.js';
import { DEFAULT_SEARCH, searchText, sortColumns, sortItems } from '../core/listview.js';
import { copiesBy, copiesByFormats } from '../core/model.js';
import { differentTitles, shownTitle } from '../core/titles.js';

// fold is text as compared when searching: lowercase, without accents.
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// WISH_SORTS are what the wishlist sorts by: a wish has no copies, formats or progress; when
// it was noted is its created (ADR-0063).
const WISH_SORTS: [column: string, name: string][] = [['id', 'Id'], ['printed_title', 'Title'], ['creator', 'Creator'], ['release_date', 'Year'], ['created', 'Added']];

// sorts are what a collection sorts by on the phone, as the computer's list (its columns,
// with the same keys in ?sort=), or the wishlist's; the first, by id, is the default: the
// order things were catalogued in.
// The table's narrow Rev. reads in full: a menu has the room.
export const sorts = (media: string): [column: string, name: string][] =>
  media === 'wish' ? WISH_SORTS : sortColumns(media).map(([column, name]) => [column, column === 'reviewed' ? label(media, column) : name]);

// ordered is rows sorted by a column, as the computer's list sorts it, in a direction. Wishes
// have no title on a copy: they go by their original title.
export function ordered(rows: Item[], column: string, dir: 1 | -1, wishes = false): Item[] {
  return sortItems(rows, wishes && column === 'printed_title' ? 'original_title' : column, dir);
}

// browse is a collection's rows that hold every word of query, in any order, in the fields
// the computer's search looks in by default (titles, creator, actors, countries by their
// names too, tags, genre, notes), seen as it sees them; all of them for an empty query.
export function browse(items: Item[], query: string): Item[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.length ? items.filter((item) => {
    const text = fold(DEFAULT_SEARCH.map((f) => searchText(item, f)).join(' '));
    return words.every((w) => text.includes(w));
  }) : [...items];
}

// title is how a row is named: the title its copies share, else its original one
// (media-shelf ADR-0030).
export const title = (item: Item): string => shownTitle(item);

// subtitle is the line under a row's title: its id, year, creator and formats.
export function subtitle(item: Item): string {
  const year = (item.release_date || '').slice(0, 4);
  return [item.id, year, list(item.creator).join(', '), heldIn(item.formats).join(' · ')].filter(Boolean).join(' · ');
}

// shown is how a value reads on the record: lists with their labels, booleans as Yes or No,
// a value of a scale with its meaning, nothing as a dash.
export function shown(col: Column, value: string | undefined, scales: Record<string, Record<string, string>> = {}): string {
  const v = value ?? '';
  if (v === '') return '—';
  if (col.type === 'boolean') return v === 'true' ? 'Yes' : 'No';
  if (col.type === 'list') return list(v).map((x) => valueLabel(col.name, x)).join(', ');
  const scale = col.scale ? scales[col.scale] : undefined;
  if (scale?.[v]) return `${v} · ${scale[v]}`;
  return v;
}

// CopyShown is a copy as the record lists it: what names it (its formats, or a game's
// platforms) and its edition, and its state.
export interface CopyShown {
  name: string; // the copy: DVD, PS3 #2, Blu-ray + 4K UHD; Whole edition
  kinds: string[]; // its kinds of edition, as they are named (Collector's)
  title?: string; // its own printed title, when the copies' titles differ (media-shelf ADR-0030)
  held?: string; // what a game's copy is held in (Physical, Code in box)
  condition?: string; // 1-5
  conditionName?: string; // as the scale names it
  unnoted?: boolean; // no condition noted, where one is expected
  missing: string[]; // its missing items, as they are named
  whole?: boolean; // the condition noted for the whole edition, not a copy
}

// copiesShown are a row's copies (media-shelf ADR-0022, ADR-0024) with their edition, what a
// game's copy is held in, their condition, as the scale names it, and their missing items. A
// condition or missing items noted for the whole edition beside values per copy are shown
// once, for the whole edition, not given to each copy.
export function copiesShown(item: Item, media: string, scale: Record<string, string> = {}): CopyShown[] {
  const byFormats = copiesByFormats(media);
  const units = list(item[copiesBy(media)]);
  const fields = { condition: item.condition, missing_items: item.missing_items, edition_types: item.edition_types, formats: item.formats, printed_title: item.printed_title };
  const whole = spreadsWhole(fields, byFormats, units);
  // each copy's title, when they differ (media-shelf ADR-0030)
  const titled = differentTitles(item, media);
  // only what it has: no empty fields
  const shown = (c: CopyShown): CopyShown => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined && v !== '' && v !== false)) as unknown as CopyShown;
  const state = (formats: string[], condition: string, missing: string[], noted: boolean) => ({
    held: byFormats ? undefined : formats.join(' + '),
    condition, conditionName: condition ? scale[condition] : undefined, unnoted: !condition && noted,
    missing: missing.map((m) => valueLabel('missing_items', m)),
  });
  const copies = readCopies(units, whole ? { ...fields, condition: '', missing_items: '' } : fields, byFormats).map((c) => shown({
    name: copyLabel(c) || '—', kinds: c.kinds.map((k) => valueLabel('edition_types', k)), title: titled ? c.title : undefined,
    ...state(c.formats, c.condition, c.missing, !whole),
  }));
  return whole ? [...copies, shown({ name: 'Whole edition', kinds: [], ...state([], item.condition || '', list(item.missing_items), true), whole: true })] : copies;
}

// copyName is a copy in one line, as the computer's item page shows it: PS3 #2 · Collector's.
export const copyName = (c: CopyShown): string => [c.name, ...(c.title ? [c.title] : []), ...c.kinds].join(' · ');

// copyState is a copy's state in one line: Physical · 4 · Like new · missing manual.
export const copyState = (c: CopyShown): string => [
  ...(c.held ? [c.held] : []),
  ...(c.condition ? [[c.condition, c.conditionName].filter(Boolean).join(' · ')] : c.unnoted ? ['No condition noted'] : []),
  ...(c.missing.length ? [`missing ${c.missing.join(', ')}`] : []),
].join(' · ') || '—';

// opensInPage tells whether a link is one of the page's own addresses, drawn without leaving
// it: not another site, a new tab, the API, or a file such as the authority (ADR-0057).
export function opensInPage(link: { origin: string; pathname: string; target: string; download: string | null }, origin: string): boolean {
  if (link.origin !== origin || link.target || link.download !== null) return false;
  return !link.pathname.startsWith('/api/') && !/\.[^/]*$/.test(link.pathname);
}
