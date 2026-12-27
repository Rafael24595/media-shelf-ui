// The phone's service worker (ADR-0058): served at /js/phone/sw.js for the scope / (the
// server says Service-Worker-Allowed). It answers the page's reads with offline.ts.

import { answer, CACHE, keepAll, keepThumbs, keyOf, type Reach, type Store, type Told, WAIT } from './offline.js';

// The worker's own types, the few it uses: the project compiles for the window (tsconfig).
interface ExtendableEvent extends Event { waitUntil(p: Promise<unknown>): void }
interface FetchEvent extends ExtendableEvent { request: Request; clientId: string; respondWith(r: Promise<Response>): void }
interface MessageEvent_ extends ExtendableEvent { data: unknown; source: Client | null }
interface Client { postMessage(m: unknown): void }
interface WorkerScope {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void>; get(id: string): Promise<Client | undefined> };
  addEventListener(type: 'install' | 'activate', fn: (e: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', fn: (e: FetchEvent) => void): void;
  addEventListener(type: 'message', fn: (e: MessageEvent_) => void): void;
}
const worker = self as unknown as WorkerScope;

const store: Store = {
  match: async (key) => (await caches.open(CACHE)).match(key),
  put: async (key, res) => (await caches.open(CACHE)).put(key, res),
  clear: async () => { await caches.delete(CACHE); },
  keys: async () => (await (await caches.open(CACHE)).keys()).map((r) => { const u = new URL(r.url); return u.pathname + u.search; }),
  delete: async (key) => { await (await caches.open(CACHE)).delete(key); },
};

// what the worker knows of the server, for as long as it lives (ADR-0058)
const reach: Reach = { down: null };

const answering = (tell?: (t: Told) => void, later?: (p: Promise<unknown>) => void) =>
  ({ fetch: (r: Request) => fetch(r), store, now: () => new Date(), wait: WAIT, tell, later, reach });

worker.addEventListener('install', (e) => e.waitUntil(worker.skipWaiting()));
worker.addEventListener('activate', (e) => e.waitUntil(worker.clients.claim()));

worker.addEventListener('fetch', (e) => {
  const key = keyOf(e.request, worker.location.origin);
  if (!key) return; // the browser asks the server, as without the worker
  const tell = (t: Told) => void worker.clients.get(e.clientId).then((c) => c?.postMessage(t));
  e.respondWith(answer(e.request, key, answering(tell, (p) => e.waitUntil(p))));
});

// The page hands the addresses it loaded before the worker was in charge, and the list's
// every small cover thumbnail (ADR-0059).
const strings = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string') : null);
worker.addEventListener('message', (e) => {
  const m = e.data as { keep?: unknown; thumbs?: unknown };
  const keep = strings(m?.keep);
  const thumbs = strings(m?.thumbs);
  e.waitUntil((async () => {
    if (keep) await keepAll(keep, worker.location.origin, answering());
    if (thumbs) await keepThumbs(thumbs, worker.location.origin, answering((t) => e.source?.postMessage(t)));
  })());
});
