import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { countBy, fold, list, pct, sameSet, toastLife, year } from '../src/core/dom.js';

describe('list', () => {
  it('splits a list value on |', () => assert.deepEqual(list('a|b|c'), ['a', 'b', 'c']));
  it('gives no values for an empty or missing cell', () => {
    assert.deepEqual(list(''), []);
    assert.deepEqual(list(undefined), []);
  });
});

describe('fold', () => {
  it('drops accents and case', () => assert.equal(fold('Ángel GARCÍA Ñu'), 'angel garcia nu'));
  it('treats a missing value as empty', () => assert.equal(fold(null), ''));
});

describe('year', () => {
  it('takes the year of a date', () => assert.equal(year('2001-05-02'), '2001'));
  it('keeps a bare year', () => assert.equal(year('1999'), '1999'));
  it('treats a missing date as empty', () => assert.equal(year(undefined), ''));
});

describe('pct', () => {
  it('rounds to a whole percentage', () => {
    assert.equal(pct(1, 3), 33);
    assert.equal(pct(2, 3), 67);
    assert.equal(pct(3, 3), 100);
  });
  it('is 0 when there is nothing to count', () => assert.equal(pct(5, 0), 0));
});

describe('countBy', () => {
  it('counts every value of a list field, most frequent first', () => {
    const rows = [{ genre: 'Drama|Comedy' }, { genre: 'Drama' }, { genre: 'Horror|Drama' }];
    assert.deepEqual(countBy(rows, 'genre'), [['Drama', 3], ['Comedy', 1], ['Horror', 1]]);
  });
  it('keeps the order of first appearance between equal counts', () => {
    assert.deepEqual(countBy([{ g: 'b' }, { g: 'a' }], 'g'), [['b', 1], ['a', 1]]);
  });
  it('ignores empty and missing cells', () => {
    assert.deepEqual(countBy([{ g: '' }, {}, { g: 'x' }], 'g'), [['x', 1]]);
  });
});

describe('sameSet', () => {
  it('compares the values, not their order', () => {
    assert.ok(sameSet(new Set(['a', 'b']), new Set(['b', 'a'])));
    assert.ok(!sameSet(new Set(['a', 'b']), new Set(['a'])));
    assert.ok(!sameSet(new Set(['a']), new Set(['b'])));
    assert.ok(sameSet(new Set(), new Set()));
  });
});

describe('toastLife', () => {
  it('keeps an error longer than a note', () => assert.ok(toastLife('err') > toastLife('')));
  it('keeps one with an action, such as Undo, longest (ADR-0066)', () => {
    const undo = { label: 'Undo', run: () => {} };
    assert.equal(toastLife('', undo), 8000);
    assert.ok(toastLife('ok', undo) > toastLife('err'));
  });
});
