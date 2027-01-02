// Figures of the summary over time (Summary's Over time card, ADR-0068), from when items were
// added (created) and consumed (consumed_on, ADR-0063): this year against the last, the last
// twelve months, the latest consumed and the items waiting longest. Pure calculations over the
// loaded data; views/home.ts turns them into links and text.
//
// consumed_on may hold a year only (YYYY), a month (YYYY-MM) or a day (YYYY-MM-DD). A date by
// year counts in its year, not in a month. The value the ADR-0032 migration gave what was
// already consumed, as the data's manifest says (media-shelf ADR-0034), is no date: consumed
// before the migration, when unknown; such rows are counted apart (undated), in no year.

import { mediaKeys } from './model.js';
import { state } from './state.js';
import { shownTitle } from './titles.js';
import type { Item } from './api-types.js';

const LISTED = 5;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface YearCount {
  year: string;
  count: number;
}

export interface MediaYears {
  media: string;
  current: YearCount;
  previous: YearCount;
  undated: number; // consumed before the migration, when unknown (media-shelf ADR-0034)
}

export interface MonthCount {
  month: string; // YYYY-MM
  label: string; // Jan…
  count: number;
  byMedia: Record<string, number>; // the count, by media type (ADR-0070)
}

export interface Dated {
  media: string;
  id: string;
  title: string;
  date: string; // as written: YYYY, YYYY-MM or YYYY-MM-DD
}

export interface Timeline {
  consumed: MediaYears[]; // the media types with anything ever consumed, in every year alike
  added: { current: number; previous: number };
  months: MonthCount[]; // the last twelve, oldest first, this one last
  yearOnly: number;     // consumed in those years, dated by year only: in no month
  undated: { media: string; count: number }[]; // consumed before the migration, when unknown (media-shelf ADR-0034)
  latest: Dated[];      // the latest consumed, dated at least by month, newest first
  waiting: Dated[];     // not consumed, added longest ago first
}

const isConsumed = (it: Item): boolean => it.consumed === 'true';
const yearOf = (date = ''): string => date.slice(0, 4);

// yearCount counts the dates of a year.
const yearCount = (dates: string[], year: string): YearCount => ({ year, count: dates.filter((d) => yearOf(d) === year).length });

// madeUp is the consumed_on the ADR-0032 migration gave what was already consumed, and the day
// it ran, as the data's manifest says (media-shelf ADR-0034); null when it says none.
export const madeUp = (): { value: string; on: string } | null => state.manifest?.migrated?.consumed_on ?? null;

// yearMonths are a year's twelve months, January first.
export const yearMonths = (year: string): MonthCount[] =>
  MONTH_NAMES.map((label, i) => ({ month: `${year}-${String(i + 1).padStart(2, '0')}`, label, count: 0, byMedia: {} }));

// yearBounds are the years the card may show (ADR-0076): from the migration's (or, without one,
// the oldest date's) to today's.
export function yearBounds(today: string): { first: string; last: string } {
  const last = yearOf(today);
  const made = madeUp();
  let first = made ? yearOf(made.on) : last;
  if (!made) {
    for (const media of mediaKeys()) for (const it of state.data[media]?.items ?? []) {
      for (const d of [it.consumed_on, it.created]) if (d && /^\d{4}/.test(d) && yearOf(d) < first) first = yearOf(d);
    }
  }
  return { first: first > last ? last : first, last };
}

// askedYear is the year the Summary's address asks for (?year=2025, ADR-0088), when it is one
// the card may show; otherwise the last, today's.
export function askedYear(search: string, bounds: { first: string; last: string }): string {
  const y = new URLSearchParams(search).get('year') ?? '';
  return /^\d{4}$/.test(y) && y >= bounds.first && y <= bounds.last ? y : bounds.last;
}

// yearQuery writes the year shown in the address, leaving out today's: the Summary as it opens.
export const yearQuery = (year: string, last: string): string => (year === last ? '' : `?year=${year}`);

// timeline works the figures out for a year (by default today's), as of today (YYYY-MM-DD).
// What the migration left undated is counted in its year only (ADR-0076): the Before column.
export function timeline(today: string, year: string = yearOf(today)): Timeline {
  const current = year;
  const previous = String(Number(current) - 1);
  const months = yearMonths(year);
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const consumed: MediaYears[] = [];
  const added = { current: 0, previous: 0 };
  const latest: Dated[] = [];
  const waiting: Dated[] = [];
  let yearOnly = 0;
  const undated: { media: string; count: number }[] = [];
  const made = madeUp();
  const madeThisYear = made !== null && yearOf(made.on) === year;

  for (const media of mediaKeys()) {
    const items = state.data[media]?.items ?? [];
    const dated = (it: Item, date: string): Dated => ({ media, id: it.id, title: shownTitle(it, media), date });
    const dates: string[] = [];
    let before = 0;
    let ever = false; // anything consumed, at any time: its figure shows in every year
    for (const it of items) {
      const created = it.created ?? '';
      if (yearOf(created) === current) added.current++;
      else if (yearOf(created) === previous) added.previous++;
      if (!isConsumed(it)) {
        if (created) waiting.push(dated(it, created));
        continue;
      }
      ever = true;
      const on = it.consumed_on ?? '';
      if (!on) continue;
      if (made && on === made.value) { if (madeThisYear) before++; continue; } // consumed before the migration
      dates.push(on);
      const month = byMonth.get(on.slice(0, 7));
      if (on.length === 4) {
        if (on === current || on === previous) yearOnly++;
      } else {
        if (month) { month.count++; month.byMedia[media] = (month.byMedia[media] ?? 0) + 1; }
        latest.push(dated(it, on));
      }
    }
    const years = { media, current: yearCount(dates, current), previous: yearCount(dates, previous), undated: before };
    if (ever) consumed.push(years); // the same row in every year, 0 when nothing (ADR-0076)
    if (before) undated.push({ media, count: before });
  }
  // newest first; an item without a day sorts as the month's start
  latest.sort((a, b) => b.date.localeCompare(a.date));
  waiting.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return { consumed, added, months, yearOnly, undated, latest: latest.slice(0, LISTED), waiting: waiting.slice(0, LISTED) };
}

// ago tells how long since a date, as of today: by day for a day, else its month.
export function ago(date: string, today: string): string {
  if (date.length < 10) return date.length === 7 ? `in ${monthName(date)}` : `in ${date}`;
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `in ${monthName(date.slice(0, 7))}`;
}

// since tells since when an item waits: its month.
export const since = (date: string): string => (date.length >= 7 ? `since ${monthName(date.slice(0, 7))}` : `since ${date}`);

const monthName = (month: string): string => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? ''} ${month.slice(0, 4)}`;

// YearFigure is how a year's figure reads, on the computer and the phone alike: the row says
// the year once (yearsHeading), and what was consumed before the migration once (undatedNote).
export interface YearFigure {
  label: string;  // Movies
  count: number;
  before: string; // watched · 2026: 42
}

// yearsHeading heads the row of this year's figures.
export const yearsHeading = (today: string): string => `Consumed in ${today.slice(0, 4)}`;

// consumedFigure is a media type's consumed this year, against the last.
export const consumedFigure = ({ current, previous, undated }: MediaYears, name: string, verb: string): YearFigure => ({
  label: name, count: current.count,
  before: `${verb.toLowerCase()} · ${previous.year}: ${previous.count || '—'}` + (undated ? ` · ${undated} undated` : ''),
});

// addedFigure is what was added this year, against the last.
export function addedFigure(added: Timeline['added'], year: string): YearFigure {
  return { label: 'Added', count: added.current, before: `${Number(year.slice(0, 4)) - 1}: ${added.previous || '—'}` };
}

// undatedNote says, once for the row, what undated means; empty when nothing is.
export function undatedNote(undated: Timeline['undated']): string {
  const made = madeUp();
  if (!made || !undated.length) return '';
  const day = `${Number(made.on.slice(8, 10))} ${MONTH_NAMES[Number(made.on.slice(5, 7)) - 1] ?? ''} ${made.on.slice(0, 4)}`;
  return `Undated: consumed before ${day}, when is not known`;
}

// barHeights are the months' bars, in % of the highest.
export const barHeights = (months: MonthCount[]): number[] => {
  const top = Math.max(1, ...months.map((m) => m.count));
  return months.map((m) => Math.round((m.count / top) * 100));
};

// yearOnlyText says how many dates are in no month; empty when none.
export const yearOnlyText = (n: number): string => (n ? `${n} dated by year only: in the years, not in the months` : '');

// segments are a month's bar by media type, each in % of the month's own count, in the
// schema's order; none for a month with nothing.
export const segments = (m: MonthCount): { media: string; share: number }[] =>
  m.count ? mediaKeys().filter((k) => m.byMedia[k]).map((media) => ({ media, share: ((m.byMedia[media] ?? 0) / m.count) * 100 })) : [];

// kindsShown are the media types the last twelve months have, for the key.
export const kindsShown = (months: MonthCount[]): string[] => mediaKeys().filter((k) => months.some((m) => m.byMedia[k]));

const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// LegendKey is a media type's part of what the key reads: its count and its share, in whole %.
export interface LegendKey { media: string; count: number; share: number }

// legend is what the bars' key reads (ADR-0074): the year's totals by media type, or one
// month's when one is pointed at (index); the types in the schema's order, the shares summing
// to 100 as far as rounding lets them.
export function legend(months: MonthCount[], index: number | null): { title: string; total: number; keys: LegendKey[] } {
  const picked = index === null ? null : months[index];
  const counts: Record<string, number> = {};
  for (const m of picked ? [picked] : months) for (const [media, n] of Object.entries(m.byMedia)) counts[media] = (counts[media] ?? 0) + n;
  const title = picked ? `${MONTH_FULL[Number(picked.month.slice(5, 7)) - 1]} ${picked.month.slice(0, 4)}` : `All of ${months[0]?.month.slice(0, 4) ?? ''}`;
  return { title, ...keysOf(counts) };
}

// keysOf are counts by media type as the key reads them, in the schema's order.
function keysOf(counts: Record<string, number>): { total: number; keys: LegendKey[] } {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const keys = mediaKeys().filter((k) => counts[k]).map((media) => ({ media, count: counts[media]!, share: Math.round((counts[media]! / total) * 100) }));
  return { total, keys };
}

// beforeLegend is what the key reads of the Before column (ADR-0075): what the migration left
// undated, by media type.
export function beforeLegend(undated: Timeline['undated'], mark: MigrationMark): { title: string; total: number; keys: LegendKey[] } {
  return { title: `Before ${mark.day}, undated`, ...keysOf(Object.fromEntries(undated.map((u) => [u.media, u.count]))) };
}

// MigrationMark is where the migration falls in the last twelve months (ADR-0075): the month,
// how far into it (0 to 1, by its day), the day as said, and how many it left undated.
export interface MigrationMark { index: number; at: number; day: string; undated: number }

// migrationMark is where the bars show the migration, when it falls in their twelve months and
// left something undated; null otherwise.
export function migrationMark(months: MonthCount[], undated: Timeline['undated']): MigrationMark | null {
  const made = madeUp();
  const total = undated.reduce((n, u) => n + u.count, 0);
  if (!made || !total) return null;
  const index = months.findIndex((m) => m.month === made.on.slice(0, 7));
  if (index < 0) return null;
  const y = Number(made.on.slice(0, 4));
  const mo = Number(made.on.slice(5, 7));
  const d = Number(made.on.slice(8, 10));
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { index, at: d / days, day: `${d} ${MONTH_NAMES[mo - 1] ?? ''}`, undated: total };
}
