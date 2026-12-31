import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { asChoice, label, next, resolve } from '../src/phone/scheme.js';

describe('light or dark on the phone (ADR-0071)', () => {
  it('reads a stored choice, anything else as automatic', () =>
    assert.deepEqual(['light', 'dark', 'auto', 'sepia', null, undefined].map(asChoice), ['light', 'dark', 'auto', 'auto', 'auto', 'auto']));
  it('moves round automatic, light and dark', () => assert.deepEqual([next('auto'), next('light'), next('dark')], ['light', 'dark', 'auto']));
  it('draws automatic as the phone says, the others as chosen', () => {
    assert.equal(resolve('auto', true), 'dark');
    assert.equal(resolve('auto', false), 'light');
    assert.equal(resolve('light', true), 'light');
    assert.equal(resolve('dark', false), 'dark');
  });
  it('says what it is and what a tap does', () => assert.equal(label('auto'), 'Light or dark: automatic (tap for light)'));
});
