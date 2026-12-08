import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { fitLinks } from '../src/core/navfit.js';

describe('fitting the top bar\'s links', () => {
  const widths = [80, 100, 120, 90];
  // all four with their three gaps: 390 + 3 * 4 = 402
  it('keeps every link when they fit, to the pixel', () => {
    assert.equal(fitLinks(widths, 402, 60, 4), 4);
    assert.equal(fitLinks(widths, 900, 60, 4), 4);
  });
  it('leaves room for More once one link is left out', () => {
    // three links (300 + 2 gaps = 308) + gap + More (60) = 372
    assert.equal(fitLinks(widths, 401, 60, 4), 3);
    assert.equal(fitLinks(widths, 372, 60, 4), 3);
    assert.equal(fitLinks(widths, 371, 60, 4), 2);
  });
  it('can leave only More', () => {
    assert.equal(fitLinks(widths, 100, 60, 4), 0);
    assert.equal(fitLinks(widths, 0, 60, 4), 0);
  });
  it('has nothing to fit without links', () => {
    assert.equal(fitLinks([], 0, 60, 4), 0);
  });
});
