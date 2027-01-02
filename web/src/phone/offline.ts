// The phone's page offline (ADR-0058): what the service worker (sw.ts) keeps and how it
// answers, and what it tells the page. Kept apart from the worker, so it runs in the tests.

export const CACHE = 'media-shelf-phone';
// PAGE_HEADER marks the pages that are not the phone's own: the code, the pause (guard.go).
export const PAGE_HEADER = 'X-Media-Shelf-Page';
// KEPT_HEADER carries, in the copy, when the answer was read from the server.
export const KEPT_HEADER = 'X-Media-Shelf-Kept';
// WAIT is how long the server has to answer before the copy does.
export const WAIT = 4000;
// AWAY is how long, after the server failed to answer, the copy answers at once: away from
// home the home address does not fail, it hangs, and the page asks for many files in a
// chain; each waiting WAIT added up to a minute.
export const AWAY = 30000;

// Reach is what the worker knows of the server: since when it has not answered, or null.
export interface Reach {
  down: number | null;
}
// PAGE_KEY is the one page: every page address is answered by it.
export const PAGE_KEY = '/';

// The data the page reads at start: kept, the taste profile among it (ADR-0084). Not the images
// nor the photos; of the thumbnails, only the covers' small ones of the list (ADR-0059), which
// keepThumbs keeps all of.
const DATA = /^\/api\/(schema|manifest|queue|wishlist|photos|thumbs|requests|profile|items\/[^/]+)$/;
const LIST_THUMB = /^\/api\/thumbs\/[^/]+\/small$/;
const THUMBS = '/api/thumbs/';
// PARALLEL is how many thumbnails are fetched at once to be kept: the server makes the
// missing ones two at a time, and the page keeps working meanwhile.
export const PARALLEL = 4;
// COVERS_TOLD is every how many covers kept the page is told how it goes.
const COVERS_TOLD = 20;

// keyOf is where the copy of a request is kept, or null when it is not kept: only reads of
// this origin, its files and its data.
export function keyOf(req: { method: string; url: string; mode?: string }, origin: string): string | null {
  if (req.method !== 'GET') return null;
  const url = new URL(req.url);
  if (url.origin !== origin) return null;
  const p = url.pathname;
  // the page's own addresses are the one page; opening a file or the API by hand is not
  if (req.mode === 'navigate') return p.startsWith('/api/') || /\.[^/]*$/.test(p) ? null : PAGE_KEY;
  if (p.startsWith('/api/')) return DATA.test(p) || LIST_THUMB.test(p) ? p + url.search : null;
  if (p === '/ca.crt' || p.startsWith('/phone/') || p.endsWith('/sw.js')) return null;
  return p + url.search;
}

// isData tells whether a key is the data's, whose answers the page hears about: the note's
// time is the data's, not a cover's.
export const isData = (key: string): boolean => key.startsWith('/api/') && !key.startsWith(THUMBS);

// Store is the copy: the browser's Cache in the worker, a Map in the tests.
export interface Store {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
  clear(): Promise<void>;
  keys(): Promise<string[]>;
  delete(key: string): Promise<void>;
}

// Told is what the worker tells the page about a data answer: from the server, or from the
// copy and when it was kept.
// The worker also tells it how the covers are being kept (keepThumbs), so the page can say so.
export type Told = { kind: 'fresh' } | { kind: 'copy'; kept: string } | { kind: 'covers'; done: number; total: number };

export interface Answering {
  fetch: (req: Request) => Promise<Response>;
  store: Store;
  now: () => Date;
  wait: number;
  tell?: (told: Told) => void;
  // later keeps the worker alive until work done after answering ends: keeping the copy.
  later?: (work: Promise<unknown>) => void;
  // reach is shared by the worker's answers; without it every answer waits for the server.
  reach?: Reach;
}

// away tells whether the server failed to answer a moment ago.
const away = (a: Answering): boolean => a.reach?.down != null && a.now().getTime() - a.reach.down < AWAY;

// answer answers a request kept under key: from the server when it answers in time, keeping
// what it says afterwards, so the page does not wait for the copy to be written; otherwise
// from the copy; with no copy, it waits for the server.
//
// While the server is away (it failed to answer a moment ago), the copy answers at once and
// the server is asked meanwhile: its first answer brings it back.
export async function answer(req: Request, key: string, a: Answering): Promise<Response> {
  const network = a.fetch(req).then((res) => {
    if (a.reach) a.reach.down = null; // it answers again
    const keeping = keep(key, res.clone(), a).catch(() => {}); // not kept: kept next time
    a.later?.(keeping);
    return res;
  });
  network.catch(() => {}); // when the copy answered first, its failure is nobody's
  if (away(a)) {
    const kept = await a.store.match(key);
    if (kept) {
      a.later?.(network.catch(() => {}));
      return fromCopy(key, kept, a);
    }
  }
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
  if (a.reach && a.reach.down == null) a.reach.down = a.now().getTime(); // too slow, or failed
  const kept = await a.store.match(key);
  if (!kept) return network;
  return fromCopy(key, kept, a);
}

function fromCopy(key: string, kept: Response, a: Answering): Response {
  if (isData(key)) a.tell?.({ kind: 'copy', kept: kept.headers.get(KEPT_HEADER) || '' });
  return kept;
}

// keep keeps a good answer of the server, stamped with the time. The computer no longer
// knowing the phone's key means it was signed out on the panel: the copy goes with it. Not
// when the phone sent no key ("code"), as when its cookie was not sent (ADR-0062): the copy
// stays, the code is asked for.
async function keep(key: string, res: Response, a: Answering): Promise<void> {
  const page = res.headers.get(PAGE_HEADER);
  if (page === 'signed-out') await a.store.clear();
  else if (res.ok && !page) await a.store.put(key, await stamped(res, a.now()));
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

// keepThumbs keeps the covers' small thumbnails of urls, the list's every one with its
// version, PARALLEL at a time, fetching only those not kept; and forgets the ones kept that
// are not in urls: changed or removed covers, so nothing piles up (ADR-0059).
export async function keepThumbs(urls: string[], origin: string, a: Answering): Promise<void> {
  const wanted = new Set<string>();
  for (const url of urls) {
    const key = keyOf({ method: 'GET', url }, origin);
    if (key?.startsWith(THUMBS)) wanted.add(key);
  }
  const kept = new Set(await a.store.keys());
  for (const key of kept) if (key.startsWith(THUMBS) && !wanted.has(key)) await a.store.delete(key);
  const missing = [...wanted].filter((key) => !kept.has(key));
  const total = missing.length;
  let done = 0;
  const next = async (): Promise<void> => {
    for (let key = missing.shift(); key; key = missing.shift()) {
      try {
        await keep(key, await a.fetch(new Request(origin + key)), a);
      } catch {
        // kept on the next visit
      }
      done++;
      if (done % COVERS_TOLD === 0 && done < total) a.tell?.({ kind: 'covers', done, total });
    }
  };
  if (total) a.tell?.({ kind: 'covers', done: 0, total });
  await Promise.all(Array.from({ length: PARALLEL }, next));
  if (total) a.tell?.({ kind: 'covers', done: total, total });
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
