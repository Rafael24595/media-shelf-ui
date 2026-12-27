// The phone's service worker (ADR-0058): served at /js/phone/sw.js for the scope / (the
// server says Service-Worker-Allowed). It answers the page's reads with offline.ts.

import { answer, CACHE, keepAll, keyOf, type Store, type Told, WAIT } from './offline.js';

// The worker's own types, the few it uses: the project compiles for the window (tsconfig).
interface ExtendableEvent extends Event { waitUntil(p: Promise<unknown>): void }
interface FetchEvent extends ExtendableEvent { request: Request; clientId: string; respondWith(r: Promise<Response>): void }
interface MessageEvent_ extends ExtendableEvent { data: unknown }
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
};

const answering = (tell?: (t: Told) => void) => ({ fetch: (r: Request) => fetch(r), store, now: () => new Date(), wait: WAIT, tell });

worker.addEventListener('install', (e) => e.waitUntil(worker.skipWaiting()));
worker.addEventListener('activate', (e) => e.waitUntil(worker.clients.claim()));

worker.addEventListener('fetch', (e) => {
  const key = keyOf(e.request, worker.location.origin);
  if (!key) return; // the browser asks the server, as without the worker
  const tell = (t: Told) => void worker.clients.get(e.clientId).then((c) => c?.postMessage(t));
  e.respondWith(answer(e.request, key, answering(tell)));
});

// The page hands the addresses it loaded before the worker was in charge.
worker.addEventListener('message', (e) => {
  const m = e.data as { keep?: unknown };
  if (Array.isArray(m?.keep)) e.waitUntil(keepAll(m.keep.filter((u): u is string => typeof u === 'string'), worker.location.origin, answering()));
});
