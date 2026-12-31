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

const MONTHS = 12;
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
  consumed: MediaYears[]; // the media types with anything consumed: in either year, or undated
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

// lastMonths are the twelve months up to today's, oldest first.
export function lastMonths(today: string): MonthCount[] {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  const out: MonthCount[] = [];
  for (let i = 0; i < MONTHS; i++) {
    out.unshift({ month: `${y}-${String(m).padStart(2, '0')}`, label: MONTH_NAMES[m - 1] ?? '', count: 0, byMedia: {} });
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}

// timeline works the figures out as of today (YYYY-MM-DD).
export function timeline(today: string): Timeline {
  const current = yearOf(today);
  const previous = String(Number(current) - 1);
  const months = lastMonths(today);
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const consumed: MediaYears[] = [];
  const added = { current: 0, previous: 0 };
  const latest: Dated[] = [];
  const waiting: Dated[] = [];
  let yearOnly = 0;
  const undated: { media: string; count: number }[] = [];
  const made = madeUp();

  for (const media of mediaKeys()) {
    const items = state.data[media]?.items ?? [];
    const dated = (it: Item, date: string): Dated => ({ media, id: it.id, title: shownTitle(it, media), date });
    const dates: string[] = [];
    let before = 0;
    for (const it of items) {
      const created = it.created ?? '';
      if (yearOf(created) === current) added.current++;
      else if (yearOf(created) === previous) added.previous++;
      if (!isConsumed(it)) {
        if (created) waiting.push(dated(it, created));
        continue;
      }
      const on = it.consumed_on ?? '';
      if (!on) continue;
      if (made && on === made.value) { before++; continue; } // consumed before the migration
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
    if (years.current.count || years.previous.count || before) consumed.push(years);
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
export function addedFigure(added: Timeline['added'], today: string): YearFigure {
  return { label: 'Added', count: added.current, before: `${Number(today.slice(0, 4)) - 1}: ${added.previous || '—'}` };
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

// legend is what the bars' key reads (ADR-0074): the twelve months' totals by media type, or one
// month's when one is pointed at (index); the types in the schema's order, the shares summing
// to 100 as far as rounding lets them.
export function legend(months: MonthCount[], index: number | null): { title: string; total: number; keys: LegendKey[] } {
  const picked = index === null ? null : months[index];
  const counts: Record<string, number> = {};
  for (const m of picked ? [picked] : months) for (const [media, n] of Object.entries(m.byMedia)) counts[media] = (counts[media] ?? 0) + n;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const keys = mediaKeys().filter((k) => counts[k]).map((media) => ({ media, count: counts[media]!, share: Math.round((counts[media]! / total) * 100) }));
  const title = picked ? `${MONTH_FULL[Number(picked.month.slice(5, 7)) - 1]} ${picked.month.slice(0, 4)}` : 'The last 12 months';
  return { title, total, keys };
}
