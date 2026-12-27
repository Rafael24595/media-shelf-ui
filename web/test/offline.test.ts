import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { answer, type Answering, asOf, keepAll, KEPT_HEADER, keyOf, oldest, PAGE_HEADER, type Store, type Told } from '../src/phone/offline.js';

const ORIGIN = 'https://192.168.1.34:8738';
const get = (path: string, mode?: string) => ({ method: 'GET', url: ORIGIN + path, mode });
const NOW = new Date('2026-12-27T10:57:00Z');

class MapStore implements Store {
  kept = new Map<string, Response>();
  cleared = 0;
  async match(key: string) { return this.kept.get(key)?.clone(); }
  async put(key: string, res: Response) { this.kept.set(key, res); }
  async clear() { this.kept.clear(); this.cleared++; }
}

function answering(store: MapStore, server: (req: Request) => Promise<Response>, told: Told[] = []): Answering {
  return { fetch: server, store, now: () => NOW, wait: 20, tell: (t) => told.push(t) };
}
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), init);
const unreachable = () => Promise.reject(new TypeError('Failed to fetch'));
const never = () => new Promise<Response>(() => {});

describe('keyOf', () => {
  it('keeps every page address as the one page', () => {
    assert.equal(keyOf(get('/item/movie/MOV-0001', 'navigate'), ORIGIN), '/');
    assert.equal(keyOf(get('/', 'navigate'), ORIGIN), '/');
  });
  it('does not keep as the page an address of the API or a file opened by hand', () => {
    assert.equal(keyOf(get('/api/schema', 'navigate'), ORIGIN), null);
    assert.equal(keyOf(get('/ca.crt', 'navigate'), ORIGIN), null);
    assert.equal(keyOf(get('/css/phone.css', 'navigate'), ORIGIN), null);
  });
  it('keeps the files and the data the page reads at start', () => {
    for (const p of ['/js/phone/main.js', '/css/phone.css', '/js/phone/look-up.html', '/api/schema', '/api/items/movie', '/api/queue',
      '/api/wishlist', '/api/photos', '/api/thumbs', '/api/requests']) assert.equal(keyOf(get(p), ORIGIN), p, p);
  });
  it('keeps neither images, thumbnails nor photos', () => {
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
    const res = await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', answering(store, async () => json({ version: '1' }), told));
    assert.deepEqual(await res.json(), { version: '1' });
    const kept = store.kept.get('/api/queue')!;
    assert.equal(kept.headers.get(KEPT_HEADER), NOW.toISOString());
    assert.deepEqual(await kept.json(), { version: '1' });
    assert.deepEqual(told, [{ kind: 'fresh' }]);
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
    await answer(new Request(ORIGIN + '/'), '/', answering(store, async () => new Response('paused', { status: 503, headers: { [PAGE_HEADER]: 'paused' } })));
    await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', answering(store, async () => new Response(null, { status: 304 })));
    await answer(new Request(ORIGIN + '/api/queue'), '/api/queue', answering(store, async () => json({}, { status: 500 })));
    assert.equal(await (await store.match('/'))!.text(), 'page');
    assert.deepEqual(await (await store.match('/api/queue'))!.json(), { version: '1' });
  });
  it('forgets the copy when the server asks for the code: the phone was signed out', async () => {
    const store = new MapStore();
    await store.put('/api/queue', json({ version: '1' }));
    const res = await answer(new Request(ORIGIN + '/'), '/', answering(store, async () => new Response('code', { headers: { [PAGE_HEADER]: 'code' } })));
    assert.equal(await res.text(), 'code', 'the page that asks for it is shown');
    assert.equal(store.kept.size, 0);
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
