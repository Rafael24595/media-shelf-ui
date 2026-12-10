import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { joinCopies, moveFormat, normalize, readCopies, splitCopy, withoutCopy, writeCopies } from '../src/core/copies.js';

const F = ['DVD', 'Blu-ray', '4K UHD'];
const keys = (cs: { formats: string[] }[]) => cs.map((c) => c.formats.join('+'));

describe('withoutCopy', () => {
  it('drops the copy prefix and leaves plain values alone', () => {
    assert.equal(withoutCopy('Blu-ray+4K UHD:slipcover'), 'slipcover');
    assert.equal(withoutCopy('slipcover'), 'slipcover');
  });
});

describe('readCopies', () => {
  it('reads unprefixed values as one copy holding every format', () => {
    assert.deepEqual(readCopies(F, '3', 'box|inserts'), [{ formats: F, condition: '3', missing: ['box', 'inserts'] }]);
  });
  it('groups prefixed values by copy and gives unnamed formats a copy of their own', () => {
    const cs = readCopies([...F, 'Digital'], 'Blu-ray+4K UHD:5|DVD:3', 'Blu-ray+4K UHD:slipcover');
    assert.deepEqual(keys(cs), ['DVD', 'Blu-ray+4K UHD', 'Digital']);
    assert.deepEqual(cs[1], { formats: ['Blu-ray', '4K UHD'], condition: '5', missing: ['slipcover'] });
    assert.deepEqual(cs[2], { formats: ['Digital'], condition: '', missing: [] });
  });
  it('drops formats no longer in the row', () => {
    assert.deepEqual(keys(readCopies(['DVD'], 'DVD:3|VHS:2', '')), ['DVD']);
  });
});

describe('writeCopies', () => {
  it('writes one copy without prefixes', () => {
    assert.deepEqual(writeCopies(F, [{ formats: F, condition: '4', missing: ['box'] }]), { condition: '4', missing_items: 'box' });
  });
  it('writes several copies with prefixes, in the order of the formats', () => {
    const cs = [
      { formats: ['4K UHD', 'Blu-ray'], condition: '5', missing: ['slipcover'] },
      { formats: ['DVD'], condition: '3', missing: [] },
    ];
    assert.deepEqual(writeCopies(F, cs), { condition: 'DVD:3|Blu-ray+4K UHD:5', missing_items: 'Blu-ray+4K UHD:slipcover' });
  });
  it('reads back what it writes', () => {
    const w = writeCopies(F, [{ formats: ['DVD'], condition: '2', missing: ['inserts'] }, { formats: ['Blu-ray', '4K UHD'], condition: '5', missing: [] }]);
    assert.deepEqual(writeCopies(F, readCopies(F, w.condition, w.missing_items)), w);
  });
});

describe('normalize', () => {
  it('keeps each format in one copy and gives new formats a copy of their own', () => {
    const cs = normalize(F, [{ formats: ['DVD', 'Blu-ray'], condition: '3', missing: [] }, { formats: ['Blu-ray'], condition: '5', missing: [] }]);
    assert.deepEqual(keys(cs), ['DVD+Blu-ray', '4K UHD']);
  });
});

describe('split, join and move', () => {
  it('splits a copy into one per format, keeping the condition and the missing items once', () => {
    const cs = splitCopy(F, { formats: F, condition: '4', missing: ['box'] });
    assert.deepEqual(keys(cs), F);
    assert.deepEqual(cs.map((c) => c.condition), ['4', '4', '4']);
    assert.deepEqual(cs.map((c) => c.missing), [['box'], [], []]);
  });
  it('joins copies with the worst condition and every missing item', () => {
    const one = joinCopies(F, [{ formats: ['DVD'], condition: '3', missing: ['box'] }, { formats: ['Blu-ray', '4K UHD'], condition: '5', missing: ['box', 'slipcover'] }]);
    assert.deepEqual(one, { formats: F, condition: '3', missing: ['box', 'slipcover'] });
  });
  it('moves a format into another copy, or out to a copy of its own', () => {
    const cs = splitCopy(F, { formats: F, condition: '', missing: [] });
    const joined = moveFormat(F, cs, '4K UHD', 1);
    assert.deepEqual(keys(joined), ['DVD', 'Blu-ray+4K UHD']);
    assert.deepEqual(keys(moveFormat(F, joined, '4K UHD', null)), ['DVD', 'Blu-ray', '4K UHD']);
  });
});
