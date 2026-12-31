// Figures of the summary over time (Summary's Over time card, ADR-0068), from when items were
// added (created) and consumed (consumed_on, ADR-0063): this year against the last, the last
// twelve months, the latest consumed and the items waiting longest. Pure calculations over the
// loaded data; views/home.ts turns them into links and text.
//
// consumed_on may hold a year only (YYYY), a month (YYYY-MM) or a day (YYYY-MM-DD). A date by
// year counts in its year, not in a month; a year where most dates are by year only is rough:
// its figure is not a count of that year (the migration dated what was already consumed by
// the year it ran in, ADR-0032).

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
  rough: boolean; // most of its dates are by year only: not a count of that year
}

export interface MediaYears {
  media: string;
  current: YearCount;
  previous: YearCount;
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
  consumed: MediaYears[]; // the media types with anything consumed in either year
  added: { current: number; previous: number };
  months: MonthCount[]; // the last twelve, oldest first, this one last
  yearOnly: number;     // consumed in those years, dated by year only: in no month
  latest: Dated[];      // the latest consumed, dated at least by month, newest first
  waiting: Dated[];     // not consumed, added longest ago first
}

const isConsumed = (it: Item): boolean => it.consumed === 'true';
const yearOf = (date = ''): string => date.slice(0, 4);

// yearCount counts the dates of a year, and tells whether most are by year only.
function yearCount(dates: string[], year: string): YearCount {
  const of = dates.filter((d) => yearOf(d) === year);
  const byYear = of.filter((d) => d.length === 4).length;
  return { year, count: of.length, rough: of.length > 0 && byYear * 2 > of.length };
}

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

  for (const media of mediaKeys()) {
    const items = state.data[media]?.items ?? [];
    const dated = (it: Item, date: string): Dated => ({ media, id: it.id, title: shownTitle(it, media), date });
    const dates: string[] = [];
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
      dates.push(on);
      const month = byMonth.get(on.slice(0, 7));
      if (on.length === 4) {
        if (on === current || on === previous) yearOnly++;
      } else {
        if (month) { month.count++; month.byMedia[media] = (month.byMedia[media] ?? 0) + 1; }
        latest.push(dated(it, on));
      }
    }
    const years = { media, current: yearCount(dates, current), previous: yearCount(dates, previous) };
    if (years.current.count || years.previous.count) consumed.push(years);
  }
  // newest first; an item without a day sorts as the month's start
  latest.sort((a, b) => b.date.localeCompare(a.date));
  waiting.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return { consumed, added, months, yearOnly, latest: latest.slice(0, LISTED), waiting: waiting.slice(0, LISTED) };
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
// the year once (yearsHeading), and whether its figures are by year only once (roughNote).
export interface YearFigure {
  label: string;  // Movies
  count: number;
  before: string; // watched · 2026: 42
}

// yearsHeading heads the row of this year's figures.
export const yearsHeading = (today: string): string => `Consumed in ${today.slice(0, 4)}`;

// consumedFigure is a media type's consumed this year, against the last.
export const consumedFigure = ({ current, previous }: MediaYears, name: string, verb: string): YearFigure =>
  ({ label: name, count: current.count, before: `${verb.toLowerCase()} · ${previous.year}: ${previous.count || '—'}` });

// addedFigure is what was added this year, against the last.
export function addedFigure(added: Timeline['added'], today: string): YearFigure {
  return { label: 'Added', count: added.current, before: `${Number(today.slice(0, 4)) - 1}: ${added.previous || '—'}` };
}

// roughNote says, once for the row, which years' figures are mostly by year only, and so not
// counts of those years; empty when none.
export function roughNote(consumed: MediaYears[]): string {
  const years = [...new Set(consumed.flatMap((m) => [m.current, m.previous].filter((y) => y.rough).map((y) => y.year)))].sort();
  if (!years.length) return '';
  return `${years.join(' and ')}: most dates by year only, so not counts of ${years.length > 1 ? 'those years' : 'that year'}`;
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
