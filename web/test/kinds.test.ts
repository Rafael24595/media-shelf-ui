import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { COLORS, kindRules, kindVar } from '../src/core/kinds.js';
import { state } from '../src/core/state.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

describe('the media types\' colours (ADR-0070, media-shelf ADR-0033)', () => {
  it('gives each type the colour the schema names', () => {
    assert.equal(kindVar('movie'), 'var(--kind-petrol)');
    assert.equal(kindVar('video_game'), 'var(--kind-ochre)');
  });
  it('draws the names of the schema\'s vocabulary', () => assert.deepEqual(COLORS, state.schema!.vocabularies.colors));
  it('gives none to a type without one, or with one the UI does not draw', () => {
    assert.equal(kindVar('vinyl'), '');
    state.schema!.media_types.book!.color = 'magenta';
    assert.equal(kindVar('book'), '');
    delete state.schema!.media_types.book!.color;
    assert.equal(kindVar('book'), '');
  });
  it('writes a rule per type with a colour, for whatever carries it', () =>
    assert.deepEqual(kindRules().split('\n'), [
      '[data-media="movie"] { --type: var(--kind-petrol); }',
      '[data-media="video_game"] { --type: var(--kind-ochre); }',
      '[data-media="book"] { --type: var(--kind-terracotta); }',
    ]));
});
