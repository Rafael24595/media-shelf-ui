import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { addedFigure, ago, consumedFigure, kindsShown, lastMonths, legend, segments, since, timeline, undatedNote, yearsHeading } from '../src/core/timeline.js';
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

describe('lastMonths', () => {
  it('lists the twelve months up to this one, across the year', () => {
    const m = lastMonths(TODAY);
    assert.equal(m.length, 12);
    assert.deepEqual([m[0]?.month, m[0]?.label, m[11]?.month, m[11]?.label], ['2026-07', 'Jul', '2027-06', 'Jun']);
  });
  it('starts in the year before from January', () => assert.equal(lastMonths('2027-01-02')[0]?.month, '2026-02'));
});

describe('timeline (ADR-0068)', () => {
  it('counts what was consumed this year and the last, by media type', () => {
    const [movies, ...rest] = timeline(TODAY).consumed;
    assert.equal(rest.length, 0, 'nothing consumed: not listed');
    assert.deepEqual(movies?.current, { year: '2027', count: 2 });
    assert.equal(movies?.undated, 0, 'nothing undated without the manifest\'s word');
    assert.deepEqual(movies?.previous, { year: '2026', count: 3 }, 'a date by year only counts in its year');
  });
  it('counts what was added each year', () => assert.deepEqual(timeline(TODAY).added, { current: 1, previous: 6 }));
  it('puts the dates with a month in their month, those by year only in none', () => {
    const t = timeline(TODAY);
    const at = (month: string) => t.months.find((m) => m.month === month)?.count;
    assert.deepEqual([at('2027-06'), at('2027-05'), at('2026-07')], [1, 1, 1]);
    assert.equal(t.yearOnly, 2);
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
    const june = timeline(TODAY).months.at(-1)!;
    assert.deepEqual(june.byMedia, { movie: 1, video_game: 1 });
    assert.deepEqual(segments(june), [{ media: 'movie', share: 50 }, { media: 'video_game', share: 50 }]);
  });
  it('splits nothing for a month with nothing', () => assert.deepEqual(segments(timeline(TODAY).months[1]!), []));
  it('keys only the media types the months have', () => assert.deepEqual(kindsShown(timeline(TODAY).months), ['movie']));
});

describe('what the migration made up (media-shelf ADR-0034)', () => {
  beforeEach(() => { state.manifest = { schema_version: 'ADR-0034', migrated: { consumed_on: { value: '2026', on: '2026-12-29' } } }; });
  it('counts it apart, in no year', () => {
    const t = timeline(TODAY);
    const [movies] = t.consumed;
    assert.deepEqual(movies?.previous, { year: '2026', count: 1 }, 'only the real one of 2026');
    assert.equal(movies?.undated, 2);
    assert.equal(consumedFigure(movies!, 'Movies', 'Watched').before, 'watched · 2026: 1 · 2 undated');
    assert.deepEqual(t.undated, [{ media: 'movie', count: 2 }]);
    assert.equal(t.yearOnly, 0, 'and in no month');
  });
  it('says once what undated means', () =>
    assert.equal(undatedNote(timeline(TODAY).undated), 'Undated: consumed before 29 Dec 2026, when is not known'));
  it('shows a type with nothing but undated', () => {
    resetState({ data: { ...data(), video_game: items({ id: 'VID-0009', original_title: 'Okami', consumed: 'true', consumed_on: '2026', created: '2026-11-16' }) } });
    state.manifest = { schema_version: 'ADR-0034', migrated: { consumed_on: { value: '2026', on: '2026-12-29' } } };
    const games = timeline(TODAY).consumed.find((m) => m.media === 'video_game');
    assert.deepEqual(games, { media: 'video_game', current: { year: '2027', count: 0 }, previous: { year: '2026', count: 0 }, undated: 1 });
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
  it('reads the twelve months by type, with their shares', () =>
    assert.deepEqual(legend(timeline(TODAY).months, null), { title: 'The last 12 months', total: 5, keys: [
      { media: 'movie', count: 3, share: 60 }, { media: 'video_game', count: 2, share: 40 }] }));
  it('reads one month when it is pointed at', () => {
    const months = timeline(TODAY).months;
    assert.deepEqual(legend(months, months.length - 1), { title: 'June 2027', total: 2, keys: [
      { media: 'movie', count: 1, share: 50 }, { media: 'video_game', count: 1, share: 50 }] });
  });
  it('reads nothing of a month with nothing', () => assert.deepEqual(legend(timeline(TODAY).months, 1), { title: 'August 2026', total: 0, keys: [] }));
});
