import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { addedFigure, ago, consumedFigure, kindsShown, lastMonths, roughNote, segments, since, timeline, yearsHeading } from '../src/core/timeline.js';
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
    assert.deepEqual(movies?.current, { year: '2027', count: 2, rough: false });
    assert.deepEqual(movies?.previous, { year: '2026', count: 3, rough: true }, 'most by year only: rough');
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
  it('says once which years are by year only', () => {
    assert.equal(roughNote(timeline(TODAY).consumed), '2026: most dates by year only, so not counts of that year');
    assert.equal(roughNote([]), '');
  });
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
