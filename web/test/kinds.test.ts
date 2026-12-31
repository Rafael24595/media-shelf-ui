import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';

import { KINDS, kindRules, kindVar } from '../src/core/kinds.js';
import { mediaKeys } from '../src/core/model.js';
import { resetState } from './fixture.js';

beforeEach(() => resetState());

describe('the media types\' colours (ADR-0070)', () => {
  it('gives each type the colour of its place in the schema', () => {
    const keys = mediaKeys();
    assert.ok(keys.length >= 2);
    keys.forEach((m, i) => assert.equal(kindVar(m), `var(--kind-${(i % KINDS) + 1})`, m));
  });
  it('gives none to a type the schema does not have', () => assert.equal(kindVar('vinyl'), ''));
  it('writes a rule per type, for whatever carries it', () => {
    const rules = kindRules().split('\n');
    assert.equal(rules.length, mediaKeys().length);
    assert.equal(rules[0], `[data-media="${mediaKeys()[0]}"] { --type: var(--kind-1); }`);
  });
});
