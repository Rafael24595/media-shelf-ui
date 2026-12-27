// The phone's page offline (ADR-0058): what the service worker (sw.ts) keeps and how it
// answers, and what it tells the page. Kept apart from the worker, so it runs in the tests.

export const CACHE = 'media-shelf-phone';
// PAGE_HEADER marks the pages that are not the phone's own: the code, the pause (guard.go).
export const PAGE_HEADER = 'X-Media-Shelf-Page';
// KEPT_HEADER carries, in the copy, when the answer was read from the server.
export const KEPT_HEADER = 'X-Media-Shelf-Kept';
// WAIT is how long the server has to answer before the copy does.
export const WAIT = 4000;
// PAGE_KEY is the one page: every page address is answered by it.
export const PAGE_KEY = '/';

// The data the page reads at start: kept. Not the images, the thumbnails nor the photos:
// away from home the items show the outline of their kind.
const DATA = /^\/api\/(schema|queue|wishlist|photos|thumbs|requests|items\/[^/]+)$/;

// keyOf is where the copy of a request is kept, or null when it is not kept: only reads of
// this origin, its files and its data.
export function keyOf(req: { method: string; url: string; mode?: string }, origin: string): string | null {
  if (req.method !== 'GET') return null;
  const url = new URL(req.url);
  if (url.origin !== origin) return null;
  const p = url.pathname;
  // the page's own addresses are the one page; opening a file or the API by hand is not
  if (req.mode === 'navigate') return p.startsWith('/api/') || /\.[^/]*$/.test(p) ? null : PAGE_KEY;
  if (p.startsWith('/api/')) return DATA.test(p) ? p + url.search : null;
  if (p === '/ca.crt' || p.startsWith('/phone/') || p.endsWith('/sw.js')) return null;
  return p + url.search;
}

// isData tells whether a key is the data's, whose answers the page hears about.
export const isData = (key: string): boolean => key.startsWith('/api/');

// Store is the copy: the browser's Cache in the worker, a Map in the tests.
export interface Store {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
  clear(): Promise<void>;
}

// Told is what the worker tells the page about a data answer: from the server, or from the
// copy and when it was kept.
export type Told = { kind: 'fresh' } | { kind: 'copy'; kept: string };

export interface Answering {
  fetch: (req: Request) => Promise<Response>;
  store: Store;
  now: () => Date;
  wait: number;
  tell?: (told: Told) => void;
}

// answer answers a request kept under key: from the server when it answers in time, keeping
// what it says; otherwise from the copy; with no copy, it waits for the server.
export async function answer(req: Request, key: string, a: Answering): Promise<Response> {
  const network = a.fetch(req).then((res) => keep(key, res, a));
  network.catch(() => {}); // when the copy answered first, its failure is nobody's
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), a.wait); });
  try {
    const first = await Promise.race([network, late]);
    if (first) {
      if (isData(key)) a.tell?.({ kind: 'fresh' });
      return first;
    }
  } catch {
    // the server cannot be reached: the copy answers
  } finally {
    clearTimeout(timer);
  }
  const kept = await a.store.match(key);
  if (!kept) return network;
  if (isData(key)) a.tell?.({ kind: 'copy', kept: kept.headers.get(KEPT_HEADER) || '' });
  return kept;
}

// keep keeps a good answer of the server, stamped with the time. The page asking for the
// code means the phone was signed out: the copy goes with it.
async function keep(key: string, res: Response, a: Answering): Promise<Response> {
  const page = res.headers.get(PAGE_HEADER);
  if (page === 'code') await a.store.clear();
  else if (res.ok && !page) await a.store.put(key, await stamped(res.clone(), a.now()));
  return res;
}

async function stamped(res: Response, at: Date): Promise<Response> {
  const headers = new Headers(res.headers);
  headers.set(KEPT_HEADER, at.toISOString());
  return new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers });
}

// keepAll fetches and keeps what is not kept yet of urls, the addresses the page loaded
// before the worker was in charge (ADR-0058, 2).
export async function keepAll(urls: string[], origin: string, a: Answering): Promise<void> {
  await Promise.all(urls.map(async (url) => {
    const key = keyOf({ method: 'GET', url, mode: url === origin + PAGE_KEY ? 'navigate' : undefined }, origin);
    if (!key || (await a.store.match(key))) return;
    try {
      await keep(key, await a.fetch(new Request(url)), a);
    } catch {
      // kept on the next visit
    }
  }));
}

// asOf is the note's time: 27 Dec, 10:57.
export function asOf(kept: string): string {
  const at = new Date(kept);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Oldest keeps the oldest time among the data answered by the copy: the note says how old
// the oldest list shown is.
export function oldest(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return a < b ? a : b; // ISO times compare as text
}
