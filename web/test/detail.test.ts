import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { carouselCount, detailSections, headChips, headFacts } from '../src/core/detail.js';
import type { Item } from '../src/core/api-types.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

const names = (media: string, item: Item) =>
  detailSections(media, item).map((s) => `${s.title}: ${s.columns.map((c) => c.name).join(' ')}`);

describe('detailSections', () => {
  it('shows only the fields with a value, the head and the copies apart', () => {
    const item = { id: 'MOV-0001', original_title: 'Alien', printed_title: 'Alien', genre: 'horror', creator: 'Ridley Scott', formats: 'DVD', consumed: 'true', notes: '', tags: '', missing_items: 'box', favorite: 'true', actors: 'Sigourney Weaver' };
    assert.deepEqual(names('movie', item), ['Content: genre actors', 'Personal: consumed']);
  });
  it('leaves out a section with nothing to show', () => {
    assert.deepEqual(names('movie', { id: 'MOV-0002', printed_title: 'Up', reviewed: 'true' }), ['Personal: reviewed']);
    assert.deepEqual(names('movie', { id: 'MOV-0003' }), []);
  });
  it("leaves a video game's platform and formats to the head and the copies", () => {
    assert.deepEqual(names('video_game', { id: 'VID-0001', platform: 'PS2', formats: 'PS2:Physical', genre: 'rpg' }), ['Content: genre']);
  });
});

describe('headFacts and headChips', () => {
  it('give the year and the creators', () => {
    assert.deepEqual(headFacts({ id: 'MOV-0001', release_date: '1979-05-25', creator: 'Ridley Scott' }), ['1979', 'Ridley Scott']);
    assert.deepEqual(headFacts({ id: 'MOV-0001' }), []);
  });
  it("give a movie's formats, a game's platforms but not its formats (they name its copies)", () => {
    assert.deepEqual(headChips('movie', { id: 'MOV-0001', formats: 'DVD|Blu-ray' }), ['DVD', 'Blu-ray']);
    assert.deepEqual(headChips('video_game', { id: 'VID-0001', platform: 'PS2|Switch', formats: 'PS2:Physical' }), ['PS2', 'Switch']);
  });
});

describe('carouselCount', () => {
  const cases: [first: number, inView: number, total: number, want: string][] = [
    [0, 3, 8, '1–3 of 8'],
    [3, 3, 8, '4–6 of 8'],
    [6, 3, 8, '7–8 of 8'],
    [0, 3, 1, '1 of 1'],
    [9, 3, 8, '8 of 8'],
    [0, 3, 0, ''],
  ];
  for (const [first, inView, total, want] of cases) {
    it(`${first}, ${inView} in view, of ${total} → ${want || 'nothing'}`, () => assert.equal(carouselCount(first, inView, total), want));
  }
});
