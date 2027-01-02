import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { isFuture } from '../src/core/dates.js';

const TODAY = '2027-01-02';

describe('a date in the future (ADR-0077)', () => {
  it('is after today, to its own precision', () => {
    assert.deepEqual(['2027-01-03', '2027-02', '2028'].map((d) => isFuture(d, TODAY)), [true, true, true]);
  });
  it('is not today, this month nor this year', () => {
    assert.deepEqual(['2027-01-02', '2027-01', '2027', '2026-12-31', '2026'].map((d) => isFuture(d, TODAY)), [false, false, false, false, false]);
  });
  it('is not empty', () => assert.equal(isFuture('', TODAY), false));
});
