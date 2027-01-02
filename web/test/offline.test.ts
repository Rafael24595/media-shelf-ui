import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { answer, type Answering, asOf, AWAY, isData, keepAll, keepThumbs, KEPT_HEADER, keyOf, oldest, PAGE_HEADER, PARALLEL, type Reach, type Store, type Told } from '../src/phone/offline.js';

const ORIGIN = 'https://192.168.1.34:8738';
const get = (path: string, mode?: string) => ({ method: 'GET', url: ORIGIN + path, mode });
const NOW = new Date('2026-12-27T10:57:00Z');

class MapStore implements Store {
  kept = new Map<string, Response>();
  cleared = 0;
  async match(key: string) { return this.kept.get(key)?.clone(); }
  async put(key: string, res: Response) { this.kept.set(key, res); }
  async clear() { this.kept.clear(); this.cleared++; }
  async keys() { return [...this.kept.keys()]; }
  async delete(key: string) { this.kept.delete(key); }
}

type Testing = Answering & { pending: Promise<unknown>[] };
function answering(store: MapStore, server: (req: Request) => Promise<Response>, told: Told[] = []): Testing {
  const pending: Promise<unknown>[] = [];
  return { fetch: server, store, now: () => NOW, wait: 20, tell: (t) => told.push(t), later: (p) => pending.push(p), pending };
}
// settled waits for what the worker keeps after answering.
const settled = (a: Testing) => Promise.all(a.pending);
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), init);
const unreachable = () => Promise.reject(new TypeError('Failed to fetch'));
const never = () => new Promise<Response>(() => {});

describe('keyOf', () => {
  it('keeps every page address as the one page', () => {
    assert.equal(keyOf(get('/item/movie/MOV-0001', 'navigate'), ORIGIN), '/');
    assert.equal(keyOf(get('/', 'navigate'), ORIGIN), '/');
    assert.equal(keyOf(get('/summary', 'navigate'), ORIGIN), '/', 'the Summary too (ADR-0069)');
  });
  it('does not keep as the page an address of the API or a file opened by hand', () => {
    assert.equal(keyOf(get('/api/schema', 'navigate'), ORIGIN), null);
    assert.equal(keyOf(get('/ca.crt', 'navigate'), ORIGIN), null);
    assert.equal(keyOf(get('/css/phone.css', 'navigate'), ORIGIN), null);
  });
  it('keeps the files and the data the page reads at start', () => {
    for (const p of ['/js/phone/main.js', '/css/phone.css', '/js/phone/look-up.html', '/api/schema', '/api/manifest', '/api/items/movie', '/api/queue',
      '/api/wishlist', '/api/photos', '/api/thumbs', '/api/requests', '/api/profile']) assert.equal(keyOf(get(p), ORIGIN), p, p);
  });
  it('keeps the covers\' small thumbnails of the list, with their version (ADR-0059)', () => {
    assert.equal(keyOf(get('/api/thumbs/MOV-0001/small?v=8182-18f2'), ORIGIN), '/api/thumbs/MOV-0001/small?v=8182-18f2');
    assert.equal(isData('/api/thumbs/MOV-0001/small?v=8182-18f2'), false, 'a cover is not the data: the note\'s time is the data\'s');
    assert.equal(isData('/api/items/movie'), true);
  });
  it('keeps neither images, the big thumbnails nor photos', () => {
    for (const p of ['/api/items/movie/MOV-0001/images/MOV-0001-001.jpg', '/api/items/movie/MOV-0001/images/MOV-0001-001.jpg/thumb',
      '/api/thumbs/MOV-0001?v=3', '/api/photos/a.jpg', '/api/photos/a.jpg/thumb', '/api/photos/a.jpg/uses']) assert.equal(keyOf(get(p), ORIGIN), null, p);
  });
  it('keeps no writes, no other site, no authority, no code and not the worker itself', () => {
    assert.equal(keyOf({ method: 'POST', url: ORIGIN + '/api/photos?folder=pending' }, ORIGIN), null);
    assert.equal(keyOf({ method: 'GET', url: 'https://example.com/x.js' }, ORIGIN), null);
    for (const p of ['/ca.crt', '/phone/code', '/js/phone/sw.js']) assert.equal(keyOf(get(p), ORIGIN), null, p);
  });
});

describe('answer', () => {
  it('answers from the server and keeps the answer, stamped', async () => {
    const store = new MapStore();
    const told: Told[] = [];
    const a = answering(store, async () => json({ version: '1' }), told);
    const res = await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', a);
    assert.deepEqual(await res.json(), { version: '1' });
    await settled(a);
    const kept = store.kept.get('/api/queue')!;
    assert.equal(kept.headers.get(KEPT_HEADER), NOW.toISOString());
    assert.deepEqual(await kept.json(), { version: '1' });
    assert.deepEqual(told, [{ kind: 'fresh' }]);
  });
  it('answers without waiting for the copy to be written', async () => {
    let written = false;
    const slow = new MapStore();
    slow.put = async (key, res) => { await new Promise((r) => setTimeout(r, 50)); slow.kept.set(key, res); written = true; };
    const a = answering(slow, async () => json({ version: '1' }));
    const res = await answer(new Request(ORIGIN + '/api/items/movie'), '/api/items/movie', a);
    assert.equal(written, false, 'the page has its answer first');
    assert.deepEqual(await res.json(), { version: '1' });
    await settled(a);
    assert.equal(written, true, 'kept afterwards');
  });
  it('answers from the copy when the server cannot be reached, and says when it was kept', async () => {
    const store = new MapStore();
    await store.put('/api/queue', json({ version: '1' }, { headers: { [KEPT_HEADER]: '2026-12-20T09:00:00.000Z' } }));
    const told: Told[] = [];
    const res = await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', answering(store, unreachable, told));
    assert.deepEqual(await res.json(), { version: '1' });
    assert.deepEqual(told, [{ kind: 'copy', kept: '2026-12-20T09:00:00.000Z' }]);
  });
  it('answers from the copy when the server is too slow', async () => {
    const store = new MapStore();
    await store.put('/', new Response('page'));
    const res = await answer(new Request(ORIGIN + '/'), '/', answering(store, never));
    assert.equal(await res.text(), 'page');
  });
  it('waits for a slow server when nothing is kept, and fails as it does', async () => {
    const slow = () => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response('late')), 40));
    assert.equal(await (await answer(new Request(ORIGIN + '/'), '/', answering(new MapStore(), slow))).text(), 'late');
    await assert.rejects(answer(new Request(ORIGIN + '/'), '/', answering(new MapStore(), unreachable)), TypeError);
  });
  it('tells the page nothing about its files', async () => {
    const told: Told[] = [];
    await answer(new Request(ORIGIN + '/css/phone.css'), '/css/phone.css', answering(new MapStore(), async () => new Response('css'), told));
    assert.deepEqual(told, []);
  });
  it('never keeps the pause, errors or unchanged answers in place of the copy', async () => {
    const store = new MapStore();
    await store.put('/', new Response('page'));
    await store.put('/api/queue', json({ version: '1' }));
    for (const [key, server] of [
      ['/', async () => new Response('paused', { status: 503, headers: { [PAGE_HEADER]: 'paused' } })],
      ['/api/queue', async () => new Response(null, { status: 304 })],
      ['/api/queue', async () => json({}, { status: 500 })],
    ] as const) {
      const a = answering(store, server);
      await answer(new Request(ORIGIN + key), key, a);
      await settled(a);
    }
    assert.equal(await (await store.match('/'))!.text(), 'page');
    assert.deepEqual(await (await store.match('/api/queue'))!.json(), { version: '1' });
  });
  it('forgets the copy when the computer no longer knows the phone: signed out on the panel', async () => {
    const store = new MapStore();
    await store.put('/api/queue', json({ version: '1' }));
    const a = answering(store, async () => new Response('code', { headers: { [PAGE_HEADER]: 'signed-out' } }));
    const res = await answer(new Request(ORIGIN + '/'), '/', a);
    assert.equal(await res.text(), 'code', 'the page that asks for it is shown');
    await settled(a);
    assert.equal(store.kept.size, 0);
  });
  it('keeps the copy when the phone sent no key: its cookie was not sent, it was not signed out', async () => {
    const store = new MapStore();
    await store.put('/api/queue', json({ version: '1' }));
    await store.put('/', new Response('page'));
    const a = answering(store, async () => new Response('code', { headers: { [PAGE_HEADER]: 'code' } }));
    const res = await answer(new Request(ORIGIN + '/'), '/', a);
    assert.equal(await res.text(), 'code', 'the code is asked for');
    await settled(a);
    assert.deepEqual([...store.kept.keys()].sort(), ['/', '/api/queue'], 'and nothing is lost, nor the code page kept as the page');
  });
});

describe('keepAll', () => {
  it('keeps what the page loaded and is not kept yet, and nothing it must not keep', async () => {
    const store = new MapStore();
    await store.put('/css/phone.css', new Response('old css'));
    const asked: string[] = [];
    const server = async (req: Request) => { asked.push(new URL(req.url).pathname); return new Response('x'); };
    await keepAll([ORIGIN + '/', ORIGIN + '/css/phone.css', ORIGIN + '/api/schema', ORIGIN + '/api/photos/a.jpg', 'https://example.com/y.js'], ORIGIN, answering(store, server));
    assert.deepEqual(asked.sort(), ['/', '/api/schema']);
    assert.deepEqual([...store.kept.keys()].sort(), ['/', '/api/schema', '/css/phone.css']);
  });
  it('leaves for the next visit what cannot be fetched', async () => {
    const store = new MapStore();
    await keepAll([ORIGIN + '/api/schema'], ORIGIN, answering(store, unreachable));
    assert.equal(store.kept.size, 0);
  });
});

describe('the note', () => {
  it('says when the data was read from the server', () => {
    assert.match(asOf('2026-12-27T10:57:00.000Z'), /^27 Dec, \d\d:57$/);
    assert.equal(asOf(''), '');
  });
  it('gives the oldest time of what the copy shows', () => {
    assert.equal(oldest('', '2026-12-20T09:00:00.000Z'), '2026-12-20T09:00:00.000Z');
    assert.equal(oldest('2026-12-20T09:00:00.000Z', '2026-12-27T10:57:00.000Z'), '2026-12-20T09:00:00.000Z');
    assert.equal(oldest('2026-12-27T10:57:00.000Z', ''), '2026-12-27T10:57:00.000Z');
  });
});

describe('keepThumbs', () => {
  const thumb = (id: string, v: string) => `${ORIGIN}/api/thumbs/${id}/small?v=${v}`;
  it('keeps every cover not kept yet, and forgets the ones changed or gone', async () => {
    const store = new MapStore();
    await store.put('/api/thumbs/MOV-0001/small?v=1', new Response('kept'));
    await store.put('/api/thumbs/MOV-0002/small?v=old', new Response('old cover'));
    await store.put('/api/thumbs/MOV-0404/small?v=1', new Response('item gone'));
    await store.put('/api/items/movie', new Response('data'));
    const asked: string[] = [];
    const server = async (req: Request) => { const u = new URL(req.url); asked.push(u.pathname + u.search); return new Response('jpeg'); };
    await keepThumbs([thumb('MOV-0001', '1'), thumb('MOV-0002', 'new'), thumb('MOV-0003', '1'), ORIGIN + '/api/schema'], ORIGIN, answering(store, server));
    assert.deepEqual(asked.sort(), ['/api/thumbs/MOV-0002/small?v=new', '/api/thumbs/MOV-0003/small?v=1'], 'only the missing');
    assert.deepEqual([...store.kept.keys()].sort(), ['/api/items/movie', '/api/thumbs/MOV-0001/small?v=1', '/api/thumbs/MOV-0002/small?v=new', '/api/thumbs/MOV-0003/small?v=1'],
      'the data untouched, nothing piled up');
  });
  it('fetches a few at a time, and leaves for the next visit what fails', async () => {
    const store = new MapStore();
    let now = 0;
    let most = 0;
    const server = async (req: Request) => {
      now++; most = Math.max(most, now);
      await new Promise((r) => setTimeout(r, 2));
      now--;
      if (req.url.includes('MOV-0005')) throw new TypeError('Failed to fetch');
      return new Response('jpeg');
    };
    const urls = Array.from({ length: 20 }, (_, i) => thumb(`MOV-${String(i + 1).padStart(4, '0')}`, '1'));
    await keepThumbs(urls, ORIGIN, answering(store, server));
    assert.equal(most, PARALLEL);
    assert.equal(store.kept.size, 19);
    assert.equal(store.kept.has('/api/thumbs/MOV-0005/small?v=1'), false);
  });
  it('tells the page how it goes, from none to all, and nothing when all are kept', async () => {
    const store = new MapStore();
    const urls = Array.from({ length: 45 }, (_, i) => thumb(`MOV-${String(i + 1).padStart(4, '0')}`, '1'));
    const told: Told[] = [];
    await keepThumbs(urls, ORIGIN, answering(store, async () => new Response('jpeg'), told));
    assert.deepEqual(told, [{ kind: 'covers', done: 0, total: 45 }, { kind: 'covers', done: 20, total: 45 }, { kind: 'covers', done: 40, total: 45 },
      { kind: 'covers', done: 45, total: 45 }]);
    const again: Told[] = [];
    await keepThumbs(urls, ORIGIN, answering(store, async () => new Response('jpeg'), again));
    assert.deepEqual(again, [], 'the next visit, nothing to say');
  });
});

// Away from home the home address hangs: once it has not answered, the copy answers at once
// for a while, instead of making every file wait (they added up to a minute).
describe('answer, while the server is away', () => {
  const at = (ms: number) => () => new Date(NOW.getTime() + ms);
  async function kept(...keys: string[]) {
    const store = new MapStore();
    for (const k of keys) await store.put(k, new Response('copy of ' + k));
    return store;
  }
  it('waits once, then answers from the copy at once', async () => {
    const store = await kept('/', '/js/phone/main.js');
    const reach: Reach = { down: null };
    const a = { ...answering(store, never), reach, wait: 30 };
    let t = Date.now();
    assert.equal(await (await answer(new Request(ORIGIN + '/'), '/', a)).text(), 'copy of /');
    assert.ok(Date.now() - t >= 25, 'the first waits');
    assert.equal(reach.down, NOW.getTime(), 'noted');
    t = Date.now();
    assert.equal(await (await answer(new Request(ORIGIN + '/js/phone/main.js'), '/js/phone/main.js', { ...a, wait: 5000 })).text(), 'copy of /js/phone/main.js');
    assert.ok(Date.now() - t < 100, 'the next at once');
  });
  it('notes a failure as well as a wait, and tells the page the data is the copy\'s', async () => {
    const store = await kept('/api/queue');
    const reach: Reach = { down: null };
    const told: Told[] = [];
    await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', { ...answering(store, unreachable, told), reach });
    assert.equal(reach.down, NOW.getTime());
    await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', { ...answering(store, never, told), reach, wait: 5000 });
    assert.deepEqual(told.map((t) => t.kind), ['copy', 'copy']);
  });
  it('asks the server meanwhile: its first answer brings it back, and is kept', async () => {
    const store = await kept('/api/queue');
    const reach: Reach = { down: NOW.getTime() };
    const a = { ...answering(store, async () => json({ version: '2' })), reach };
    assert.equal(await (await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', a)).text(), 'copy of /api/queue', 'the copy, at once');
    await settled(a);
    assert.equal(reach.down, null, 'back');
    assert.deepEqual(await (await store.match('/api/queue'))!.json(), { version: '2' }, 'and kept');
  });
  it('waits for the server again after a while, and for what has no copy', async () => {
    const store = await kept('/');
    const slowly = () => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response('fresh')), 10));
    const old: Reach = { down: NOW.getTime() };
    assert.equal(await (await answer(new Request(ORIGIN + '/'), '/', { ...answering(store, slowly), reach: old, now: at(AWAY + 1), wait: 1000 })).text(), 'fresh');
    const down: Reach = { down: NOW.getTime() };
    assert.equal(await (await answer(new Request(ORIGIN + '/css/x.css'), '/css/x.css', { ...answering(store, slowly), reach: down, wait: 1000 })).text(), 'fresh', 'no copy: the server');
  });
});
