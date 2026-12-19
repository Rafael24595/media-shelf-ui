import { strict as assert } from 'node:assert';
import { afterEach, describe, it } from 'node:test';

import { counted, kept, loadPhotos, loadQueue } from '../src/core/api.js';
import { state } from '../src/core/state.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// answer makes fetch answer every call with body
const answer = (body: unknown) => {
  globalThis.fetch = (async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => structuredClone(body) })) as unknown as typeof fetch;
};

// server answers like the server's revalidation: 304 when If-None-Match holds the ETag of
// body, otherwise body with it; it records the If-None-Match of every call.
const server = (body: unknown, tag: string) => {
  const sent: (string | null)[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const asked = new Headers(init?.headers).get('If-None-Match');
    sent.push(asked);
    if (asked === tag) return { ok: false, status: 304, headers: new Headers({ ETag: tag }), json: async () => { throw new Error('no body'); } };
    return { ok: true, status: 200, headers: new Headers({ ETag: tag }), json: async () => structuredClone(body) };
  }) as unknown as typeof fetch;
  return sent;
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

describe('reloading an unchanged list', () => {
  it('asks a data file only if its version changed, and keeps what is loaded on 304', async () => {
    const sent = server({ version: 'v1', items: [{ id: 'REV-0001', status: 'open' }] }, '"v1"');
    await loadQueue();
    const loaded = state.queue;
    await loadQueue({ keep: true });
    assert.deepEqual(sent, [null, '"v1"']);
    assert.equal(state.queue, loaded);
  });
  it('does not revalidate a load that wants a new copy', async () => {
    const sent = server({ version: 'v1', items: [] }, '"v1"');
    await loadQueue();
    await loadQueue();
    assert.deepEqual(sent, [null, null]);
  });
  it('uses the last photos again on 304, as a copy', async () => {
    const photo = { name: 'a.jpg', folder: 'pending' };
    const sent = server({ configured: true, photos: [photo] }, '"p1"');
    await loadPhotos();
    state.photos!.list[0]!.folder = 'processed';
    await loadPhotos();
    assert.deepEqual(sent, [null, '"p1"']);
    assert.equal(state.photos!.byName.get('a.jpg')!.folder, 'pending');
  });
});

describe('counted', () => {
  it('tells the start and each load as it ends, in the order they end', async () => {
    const heard: string[] = [];
    let endFirst!: () => void;
    const first = new Promise<void>((done) => { endFirst = done; });
    const run = counted([first, Promise.resolve()], (done, total) => heard.push(`${done}/${total}`));
    await new Promise((done) => setTimeout(done));
    assert.deepEqual(heard, ['0/2', '1/2']);
    endFirst();
    await run;
    assert.deepEqual(heard, ['0/2', '1/2', '2/2']);
  });

  it('fails as Promise.all does, and needs no progress', async () => {
    await assert.rejects(counted([Promise.resolve(), Promise.reject(new Error('no'))]), /no/);
    await counted([]);
  });
});
