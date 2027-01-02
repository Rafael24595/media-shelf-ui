import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { addedFigure, ago, askedYear, beforeLegend, consumedFigure, kindsShown, legend, migrationMark, segments, since, timeline, undatedNote, yearBounds, yearMonths, yearQuery, yearsHeading } from '../src/core/timeline.js';
import { state } from '../src/core/state.js';
import { items, resetState } from './fixture.js';

const TODAY = '2027-06-15';

const data = () => ({
  movie: items(
    { id: 'MOV-0001', original_title: 'Heat', consumed: 'true', consumed_on: '2027-06-13', created: '2026-11-16' },
    { id: 'MOV-0002', original_title: 'Casablanca', consumed: 'true', consumed_on: '2027-05', created: '2026-11-16' },
    { id: 'MOV-0003', original_title: 'Old one', consumed: 'true', consumed_on: '2026', created: '2026-11-16' },
    { id: 'MOV-0004', original_title: 'Older one', consumed: 'true', consumed_on: '2026', created: '2026-11-16' },
    { id: 'MOV-0005', original_title: 'Waiting', consumed: 'false', consumed_on: '', created: '2026-12-09' },
    { id: 'MOV-0006', original_title: 'Last year', consumed: 'true', consumed_on: '2026-07-02', created: '2027-01-04' },
  ),
  video_game: items(
    { id: 'VID-0001', original_title: 'Okami', consumed: 'false', consumed_on: '', created: '2026-11-16' },
  ),
  book: items(),
});

beforeEach(() => resetState({ data: data() }));

describe('yearMonths (ADR-0076)', () => {
  it('lists a year\'s twelve months, January first', () => {
    const m = yearMonths('2027');
    assert.equal(m.length, 12);
    assert.deepEqual([m[0]?.month, m[0]?.label, m[11]?.month, m[11]?.label], ['2027-01', 'Jan', '2027-12', 'Dec']);
  });
});

describe('timeline (ADR-0068)', () => {
  it('counts what was consumed this year and the last, by media type', () => {
    const [movies, ...rest] = timeline(TODAY).consumed;
    assert.equal(rest.length, 0, 'nothing ever consumed: not listed');
    assert.deepEqual(movies?.current, { year: '2027', count: 2 });
    assert.equal(movies?.undated, 0, 'nothing undated without the manifest\'s word');
    assert.deepEqual(movies?.previous, { year: '2026', count: 3 }, 'a date by year only counts in its year');
  });
  it('counts what was added each year', () => assert.deepEqual(timeline(TODAY).added, { current: 1, previous: 6 }));
  it('puts the dates with a month in their month, those by year only in none', () => {
    const t = timeline(TODAY);
    const at = (month: string) => t.months.find((m) => m.month === month)?.count;
    assert.deepEqual([at('2027-06'), at('2027-05'), at('2026-07')], [1, 1, undefined], 'this year\'s months only');
    assert.equal(t.yearOnly, 2);
    assert.equal(timeline(TODAY, '2026').months.find((m) => m.month === '2026-07')?.count, 1, 'the year before, when shown');
  });
  it('lists the latest consumed, newest first, without the ones by year only', () =>
    assert.deepEqual(timeline(TODAY).latest.map((d) => d.title), ['Heat', 'Casablanca', 'Last year']));
  it('lists what waits, added longest ago first', () =>
    assert.deepEqual(timeline(TODAY).waiting.map((d) => `${d.media} ${d.title}`), ['video_game Okami', 'movie Waiting']));
  it('is empty with no data', () => {
    resetState({ data: { movie: items() } });
    const t = timeline(TODAY);
    assert.deepEqual([t.consumed, t.latest, t.waiting, t.yearOnly], [[], [], [], 0]);
  });
});

describe('ago and since', () => {
  it('tells days, weeks, then the month', () => {
    assert.equal(ago('2027-06-15', TODAY), 'today');
    assert.equal(ago('2027-06-14', TODAY), 'yesterday');
    assert.equal(ago('2027-06-05', TODAY), '10 days ago');
    assert.equal(ago('2027-05-10', TODAY), '5 weeks ago');
    assert.equal(ago('2027-02-10', TODAY), 'in Feb 2027');
  });
  it('tells the month of a date by month', () => assert.equal(ago('2027-05', TODAY), 'in May 2027'));
  it('tells since when by month', () => assert.equal(since('2026-11-16'), 'since Nov 2026'));
});

describe('the year figures read once per row (ADR-0068)', () => {
  it('heads the row with the year', () => assert.equal(yearsHeading(TODAY), 'Consumed in 2027'));
  it('labels a figure by its type, its verb and last year below', () => {
    const [movies] = timeline(TODAY).consumed;
    assert.deepEqual(consumedFigure(movies!, 'Movies', 'Watched'), { label: 'Movies', count: 2, before: 'watched · 2026: 3' });
  });
  it('says what was added, against last year', () =>
    assert.deepEqual(addedFigure({ current: 4, previous: 0 }, TODAY), { label: 'Added', count: 4, before: '2026: —' }));
  it('says nothing undated without what the migration made up', () => assert.equal(undatedNote(timeline(TODAY).undated), ''));
});

describe('the months by media type (ADR-0070)', () => {
  it('counts each month by media type', () => {
    resetState({ data: { ...data(), video_game: items({ id: 'VID-0002', original_title: 'Okami', consumed: 'true', consumed_on: '2027-06-02', created: '2027-01-01' }) } });
    const june = timeline(TODAY).months[5]!;
    assert.deepEqual(june.byMedia, { movie: 1, video_game: 1 });
    assert.deepEqual(segments(june), [{ media: 'movie', share: 50 }, { media: 'video_game', share: 50 }]);
  });
  it('splits nothing for a month with nothing', () => assert.deepEqual(segments(timeline(TODAY).months[8]!), []));
  it('keys only the media types the months have', () => assert.deepEqual(kindsShown(timeline(TODAY).months), ['movie']));
});

describe('what the migration made up (media-shelf ADR-0034)', () => {
  beforeEach(() => { state.manifest = { schema_version: 'ADR-0034', migrated: { consumed_on: { value: '2026', on: '2026-12-29' } } }; });
  it('counts it apart, in no year, and in the migration\'s year only (ADR-0076)', () => {
    const t = timeline(TODAY, '2026');
    const [movies] = t.consumed;
    assert.deepEqual(movies?.current, { year: '2026', count: 1 }, 'only the real one of 2026');
    assert.equal(movies?.undated, 2);
    assert.equal(consumedFigure(movies!, 'Movies', 'Watched').before, 'watched · 2025: — · 2 undated');
    assert.deepEqual(t.undated, [{ media: 'movie', count: 2 }]);
    assert.equal(t.yearOnly, 0, 'and in no month');
    const next = timeline(TODAY);
    assert.deepEqual(next.undated, [], 'not in another year');
    assert.deepEqual(next.consumed[0]?.previous, { year: '2026', count: 1 }, 'nor in the year before\'s figure');
  });
  it('says once what undated means', () =>
    assert.equal(undatedNote(timeline(TODAY, '2026').undated), 'Undated: consumed before 29 Dec 2026, when is not known'));
  it('shows a type with nothing but undated', () => {
    resetState({ data: { ...data(), video_game: items({ id: 'VID-0009', original_title: 'Okami', consumed: 'true', consumed_on: '2026', created: '2026-11-16' }) } });
    state.manifest = { schema_version: 'ADR-0034', migrated: { consumed_on: { value: '2026', on: '2026-12-29' } } };
    const games = timeline(TODAY, '2026').consumed.find((m) => m.media === 'video_game');
    assert.deepEqual(games, { media: 'video_game', current: { year: '2026', count: 0 }, previous: { year: '2025', count: 0 }, undated: 1 });
  });
  it('takes a real year as a date', () => {
    state.manifest = { schema_version: 'ADR-0034', migrated: { consumed_on: { value: '2025', on: '2025-12-29' } } };
    assert.deepEqual(timeline(TODAY).undated, []);
  });
});

describe('the bars\' key (ADR-0074)', () => {
  beforeEach(() => resetState({ data: { ...data(), video_game: items(
    { id: 'VID-0002', original_title: 'Okami', consumed: 'true', consumed_on: '2027-06-02', created: '2027-01-01' },
    { id: 'VID-0003', original_title: 'Ico', consumed: 'true', consumed_on: '2027-05-20', created: '2027-01-01' },
  ) } }));
  it('reads the year by type, with their shares', () =>
    assert.deepEqual(legend(timeline(TODAY).months, null), { title: 'All of 2027', total: 4, keys: [
      { media: 'movie', count: 2, share: 50 }, { media: 'video_game', count: 2, share: 50 }] }));
  it('reads one month when it is pointed at', () => {
    const months = timeline(TODAY).months;
    assert.deepEqual(legend(months, 5), { title: 'June 2027', total: 2, keys: [
      { media: 'movie', count: 1, share: 50 }, { media: 'video_game', count: 1, share: 50 }] });
  });
  it('reads nothing of a month with nothing', () => assert.deepEqual(legend(timeline(TODAY).months, 8), { title: 'September 2027', total: 0, keys: [] }));
});

describe('where the migration falls (ADR-0075)', () => {
  beforeEach(() => { state.manifest = { schema_version: 'ADR-0034', migrated: { consumed_on: { value: '2026', on: '2026-12-29' } } }; });
  it('marks its month and its day, in its year', () => {
    const t = timeline('2027-01-01', '2026');
    assert.deepEqual(migrationMark(t.months, t.undated), { index: 11, at: 29 / 31, day: '29 Dec', undated: 2 });
  });
  it('reads the Before column by type', () => {
    const t = timeline('2027-01-01', '2026');
    assert.deepEqual(beforeLegend(t.undated, migrationMark(t.months, t.undated)!), { title: 'Before 29 Dec, undated', total: 2, keys: [{ media: 'movie', count: 2, share: 100 }] });
  });
  it('marks nothing in another year', () => {
    const t = timeline('2027-01-01');
    assert.equal(migrationMark(t.months, t.undated), null);
  });
  it('marks nothing without what the migration made up', () => {
    state.manifest = null;
    const t = timeline('2027-01-01');
    assert.equal(migrationMark(t.months, t.undated), null);
  });
});

describe('the years the card may show (ADR-0076)', () => {
  it('goes from the migration\'s year to this one', () => {
    state.manifest = { schema_version: 'ADR-0034', migrated: { consumed_on: { value: '2026', on: '2026-12-29' } } };
    assert.deepEqual(yearBounds('2028-03-01'), { first: '2026', last: '2028' });
  });
  it('without a migration, from the oldest date', () => assert.deepEqual(yearBounds(TODAY), { first: '2026', last: '2027' }));
  it('is this year alone without dates', () => {
    resetState({ data: { movie: items() } });
    assert.deepEqual(yearBounds(TODAY), { first: '2027', last: '2027' });
  });
});

describe('the same row in every year (ADR-0076)', () => {
  it('shows every type with anything ever consumed, 0 when nothing that year', () => {
    resetState({ data: { ...data(), video_game: items({ id: 'VID-0002', original_title: 'Okami', consumed: 'true', consumed_on: '2026-03-01', created: '2026-01-01' }) } });
    const rows = (year: string) => timeline(TODAY, year).consumed.map((m) => `${m.media} ${m.current.count}`);
    assert.deepEqual(rows('2027'), ['movie 2', 'video_game 0']);
    assert.deepEqual(rows('2026'), ['movie 3', 'video_game 1']);
  });
});

describe('the year in the address of the Summary (ADR-0088)', () => {
  const bounds = { first: '2026', last: '2027' };
  it('takes a year the card may show', () => {
    assert.equal(askedYear('?year=2026', bounds), '2026');
    assert.equal(askedYear('?year=2027', bounds), '2027');
  });
  it('takes the current year for anything else', () => {
    for (const q of ['', '?year=2025', '?year=2028', '?year=26', '?year=abcd', '?other=1']) assert.equal(askedYear(q, bounds), '2027', q);
  });
  it('leaves the current year out of the address', () => {
    assert.equal(yearQuery('2026', '2027'), '?year=2026');
    assert.equal(yearQuery('2027', '2027'), '');
  });
});
