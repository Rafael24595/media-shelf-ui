import { strict as assert } from 'node:assert';
import { afterEach, describe, it } from 'node:test';

import { kept, loadQueue } from '../src/core/api.js';
import { state } from '../src/core/state.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// answer makes fetch answer every call with body
const answer = (body: unknown) => {
  globalThis.fetch = (async () => ({ ok: true, json: async () => structuredClone(body) })) as unknown as typeof fetch;
};

describe('kept', () => {
  const a = { version: 'v1', items: [] };
  it('keeps the current file only when asked and still at the same version', () => {
    assert.equal(kept(a, { version: 'v1', items: [] }, { keep: true }), a);
    assert.notEqual(kept(a, { version: 'v1', items: [] }), a);
    assert.notEqual(kept(a, { version: 'v2', items: [] }, { keep: true }), a);
    assert.notEqual(kept(null, { version: 'v1', items: [] }, { keep: true }), null);
  });
});

describe('loadQueue', () => {
  it('keeps the entries a view holds when coming back finds the same version', async () => {
    answer({ version: 'v1', items: [{ id: 'REV-0001', status: 'open' }] });
    await loadQueue();
    const entry = state.queue!.items[0]!;
    await loadQueue({ keep: true });
    // a view resolving entry must change what the navigation bar counts
    entry.status = 'resolved';
    assert.equal(state.queue!.items.filter((e) => e.status === 'open').length, 0);
  });
  it('takes the new entries when the file changed', async () => {
    answer({ version: 'v1', items: [{ id: 'REV-0001', status: 'open' }] });
    await loadQueue();
    answer({ version: 'v2', items: [{ id: 'REV-0001', status: 'resolved' }] });
    await loadQueue({ keep: true });
    assert.equal(state.queue!.version, 'v2');
    assert.equal(state.queue!.items[0]!.status, 'resolved');
  });
});
