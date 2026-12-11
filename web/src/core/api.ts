// HTTP access to the server (/api/...) and the loaders that fill state from it.

import type { Collection, ErrorResponse, PhoneStatus, PhotoList, RequestList, Schema, ThumbList, WishlistResponse } from './api-types.js';
import { mediaKeys } from './model.js';
import { state, type Loaded, type Photos, type Requests, type Wishlist } from './state.js';

// ApiError is a request the server answered with an error: its status and what it said.
export class ApiError extends Error {
  status: number;
  body: Partial<ErrorResponse>;

  constructor(status: number, body: Partial<ErrorResponse>) {
    super(body?.message || body?.error || `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

// listeners called after every successful write, such as the sync bar, which counts the
// local changes again
const writeListeners: (() => void)[] = [];
export const onWrite = (fn: () => void): void => { writeListeners.push(fn); };

// api calls the server and returns its JSON answer, which the caller says the shape of (T,
// from api-types.ts); version goes in If-Match. A failed call throws ApiError.
export async function api<T>(method: string, url: string, body?: unknown, version?: string): Promise<T> {
  const headers: Record<string, string> = {};
  const opts: RequestInit = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  if (version) headers['If-Match'] = `"${version}"`;
  const res = await fetch(url, opts);
  const json: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json as Partial<ErrorResponse>);
  if (method !== 'GET') for (const fn of writeListeners) fn();
  return json as T;
}

export async function loadSchema(): Promise<void> {
  state.schema = await api<Schema>('GET', '/api/schema');
}

// Load options. keep: when the file is still at the version loaded, keep what is loaded instead
// of the new copy. The views drawn from it hold its objects and change them on each write;
// replacing them without drawing the views again (a reload on coming back to the tab that
// finds nothing new) would leave the views writing to objects nobody reads, such as the
// counts of the navigation bar.
export interface LoadOptions { keep?: boolean }

// kept is what a loader stores: the current file when keep applies, otherwise the new one.
export function kept<T extends { version: string }>(current: T | null | undefined, loaded: T, opts: LoadOptions = {}): T {
  return opts.keep && current?.version === loaded.version ? current : loaded;
}

export async function loadMedia(media: string, opts: LoadOptions = {}): Promise<Loaded> {
  const c = await api<Collection>('GET', `/api/items/${media}`);
  return (state.data[media] = kept(state.data[media], { version: c.version, items: c.items }, opts));
}

export async function loadQueue(opts: LoadOptions = {}): Promise<Loaded> {
  const c = await api<Collection>('GET', '/api/queue');
  return (state.queue = kept(state.queue, { version: c.version, items: c.items }, opts));
}

export async function loadWishlist(opts: LoadOptions = {}): Promise<Wishlist> {
  const c = await api<WishlistResponse>('GET', '/api/wishlist');
  return (state.wishlist = kept(state.wishlist, { version: c.version, items: c.items, owned: c.owned || {} }, opts));
}

export async function loadPhotos(): Promise<Photos> {
  try {
    const c = await api<PhotoList>('GET', '/api/photos');
    state.photos = { configured: c.configured, list: c.photos, byName: new Map(c.photos.map((p) => [p.name, p])) };
  } catch {
    state.photos = { configured: false, list: [], byName: new Map() };
  }
  return state.photos;
}

export async function loadAll(opts: LoadOptions = {}): Promise<void> {
  await Promise.all([...mediaKeys().map((m) => loadMedia(m, opts)), loadQueue(opts), loadWishlist(opts), loadPhotos(), loadRequests()]);
}

export async function loadRequests(): Promise<Requests> {
  let read: RequestList;
  let checked: Date | undefined;
  try {
    read = await api<RequestList>('GET', '/api/requests');
    checked = new Date();
  } catch {
    read = { configured: false, notifiers: [], heartbeat_grace_seconds: 0, requests: [] };
  }
  return (state.requests = { ...read, list: read.requests || [], checked });
}

// postJSON sends a request-endpoint call (they need the X-Media-Shelf header).
export async function postJSON<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Media-Shelf': '1' }, body: JSON.stringify(body) });
  const out: Partial<ErrorResponse> = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || out.message || r.statusText);
  for (const fn of writeListeners) fn();
  return out as T;
}

// loadPhone fills state.phone with the phone's access (ADR-0033); off when it cannot be read.
export async function loadPhone(): Promise<PhoneStatus> {
  try {
    state.phone = await api<PhoneStatus>('GET', '/api/phone');
  } catch {
    state.phone = { on: false, addresses: [] };
  }
  return state.phone;
}

// renewPhoneCode makes a new code, which signs out every phone.
export async function renewPhoneCode(): Promise<PhoneStatus> {
  return (state.phone = await postJSON<PhoneStatus>('/api/phone/code', {}));
}

// loadThumbs fills state.thumbs with the version of every cover thumbnail, by id (ADR-0017);
// on failure there are none, so no preview is offered rather than one that would fail.
export async function loadThumbs(): Promise<Record<string, string>> {
  try {
    state.thumbs = (await api<ThumbList>('GET', '/api/thumbs')).thumbs || {};
  } catch {
    state.thumbs = {};
  }
  return state.thumbs;
}
