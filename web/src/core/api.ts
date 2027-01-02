// HTTP access to the server (/api/...) and the loaders that fill state from it.

import type { Collection, CoverList, DeletedImage, ErrorResponse, Manifest, PhoneStatus, Photo, PhotoList, PhotoUses, RequestList, Schema, ThumbList, Trashed, TrashResult, WishlistResponse } from './api-types.js';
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

// loadManifest loads what the data's manifest says (media-shelf ADR-0034); without it (an
// older server, no copy offline) the figures take every date as a date.
export async function loadManifest(): Promise<void> {
  try { state.manifest = await api<Manifest>('GET', '/api/manifest'); } catch { state.manifest = null; }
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

// getIfChanged reads a list the interface reloads behind every page, unless the server still
// has the answer whose ETag is tag: then it answers 304 and this returns null, with nothing
// sent or parsed again. The data files' ETag is their version; the others' is in the answer.
export async function getIfChanged<T>(url: string, tag?: string): Promise<{ body: T; tag: string } | null> {
  const res = await fetch(url, tag ? { headers: { 'If-None-Match': tag } } : {});
  if (res.status === 304 && tag) return null;
  const json: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json as Partial<ErrorResponse>);
  return { body: json as T, tag: res.headers.get('ETag') || '' };
}

// loadFile reads a data file. With keep, it asks for it only if it changed since the version
// loaded (kept), and keeps what is loaded when it did not.
async function loadFile<T extends { version: string }>(url: string, current: T | null | undefined, opts: LoadOptions, read: (c: Collection & Partial<WishlistResponse>) => T): Promise<T> {
  const got = await getIfChanged<Collection & Partial<WishlistResponse>>(url, opts.keep && current ? `"${current.version}"` : undefined);
  return got ? kept(current, read(got.body), opts) : current!;
}

export async function loadMedia(media: string, opts: LoadOptions = {}): Promise<Loaded> {
  return (state.data[media] = await loadFile(`/api/items/${media}`, state.data[media], opts, (c) => ({ version: c.version, items: c.items })));
}

export async function loadQueue(opts: LoadOptions = {}): Promise<Loaded> {
  return (state.queue = await loadFile('/api/queue', state.queue, opts, (c) => ({ version: c.version, items: c.items })));
}

export async function loadWishlist(opts: LoadOptions = {}): Promise<Wishlist> {
  return (state.wishlist = await loadFile('/api/wishlist', state.wishlist, opts, (c) => ({ version: c.version, items: c.items, owned: c.owned || {} })));
}

// the last answer of the lists without a version (photos, requests), by URL, to use again
// when the server says it has not changed; a copy, so changes made to what was built from it
// do not reach it
const lastAnswers = new Map<string, { tag: string; body: unknown }>();

// getList reads such a list, or its last answer when it has not changed.
export async function getList<T>(url: string): Promise<T> {
  const last = lastAnswers.get(url);
  const got = await getIfChanged<T>(url, last?.tag);
  if (!got) return structuredClone(last!.body) as T;
  if (got.tag) lastAnswers.set(url, { tag: got.tag, body: structuredClone(got.body) });
  return got.body;
}

export async function loadPhotos(): Promise<Photos> {
  try {
    const c = await getList<PhotoList>('/api/photos');
    state.photos = { configured: c.configured, list: c.photos, byName: new Map(c.photos.map((p) => [p.name, p])) };
  } catch {
    state.photos = { configured: false, list: [], byName: new Map() };
  }
  return state.photos;
}

export async function loadAll(opts: LoadOptions = {}, progress?: Progress): Promise<void> {
  await counted([...mediaKeys().map((m) => loadMedia(m, opts)), loadQueue(opts), loadWishlist(opts), loadPhotos(), loadRequests()], progress);
}

// Progress hears how many of a set of loads have ended, as each one does.
export type Progress = (done: number, total: number) => void;

// counted waits for every promise, as Promise.all, telling progress (when given) at the start
// and as each one ends, in whatever order they end.
export async function counted(loads: Promise<unknown>[], progress?: Progress): Promise<void> {
  let done = 0;
  progress?.(done, loads.length);
  await Promise.all(loads.map((p) => p.then(() => progress?.(++done, loads.length))));
}

export async function loadRequests(): Promise<Requests> {
  let read: RequestList;
  let checked: Date | undefined;
  try {
    read = await getList<RequestList>('/api/requests');
    checked = new Date();
  } catch {
    read = { configured: false, notifiers: [], heartbeat_grace_seconds: 0, requests: [] };
  }
  return (state.requests = { ...read, list: read.requests || [], checked });
}

// postJSON sends a request-endpoint call (they need the X-Media-Shelf header).
export function postJSON<T>(url: string, body: unknown): Promise<T> {
  return sendJSON<T>('POST', url, body);
}

// sendJSON sends a call that needs the X-Media-Shelf header, with any method, and the version
// read last when the call changes a file (If-Match).
export async function sendJSON<T>(method: string, url: string, body?: unknown, version?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Media-Shelf': '1' };
  if (version) headers['If-Match'] = `"${version}"`;
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  const r = await fetch(url, init);
  const out: Partial<ErrorResponse> = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, out);
  for (const fn of writeListeners) fn();
  return out as T;
}

// photoUses says what uses a photo, before deleting it (ADR-0037).
export const photoUses = (name: string): Promise<PhotoUses> => api<PhotoUses>('GET', `/api/photos/${encodeURIComponent(name)}/uses`);

// trashPhoto moves a photo to the trash, taking it out of the entries that list it; version is
// the queue's, as photoUses gave it. folder says which photo, when several share its name
// (ADR-0080).
export const trashPhoto = (name: string, version: string, folder?: string): Promise<TrashResult> =>
  sendJSON<TrashResult>('POST', `/api/photos/${encodeURIComponent(name)}/trash${folder === undefined ? '' : `?folder=${encodeURIComponent(folder)}`}`, undefined, version);

// loadTrash reads the photos in the trash.
export async function loadTrash(): Promise<Trashed[]> {
  return (state.trash = (await api<{ photos: Trashed[] }>('GET', '/api/trash')).photos);
}

// restorePhoto puts a photo of the trash back where it was.
export const restorePhoto = (path: string): Promise<Photo> => sendJSON<Photo>('POST', '/api/trash/restore', { path });

// purgePhotos deletes a photo of the trash for good; without a path, every one.
export const purgePhotos = (path?: string): Promise<{ deleted: number }> =>
  sendJSON<{ deleted: number }>('DELETE', path ? `/api/trash?path=${encodeURIComponent(path)}` : '/api/trash');

// loadDeletedImages reads the images removed from the items (ADR-0041).
export async function loadDeletedImages(): Promise<DeletedImage[]> {
  return (state.deletedImages = (await api<{ images: DeletedImage[] }>('GET', '/api/deleted-images')).images);
}

// restoreImage puts a removed image back among its item's images.
export const restoreImage = (path: string): Promise<unknown> => sendJSON('POST', '/api/deleted-images/restore', { path });

// purgeImages deletes a removed image for good; without a path, every one.
export const purgeImages = (path?: string): Promise<{ deleted: number }> =>
  sendJSON<{ deleted: number }>('DELETE', path ? `/api/deleted-images?path=${encodeURIComponent(path)}` : '/api/deleted-images');

// loadPhone fills state.phone with the phone's access (ADR-0033, ADR-0034); off when it
// cannot be read.
export async function loadPhone(): Promise<PhoneStatus> {
  try {
    state.phone = await api<PhoneStatus>('GET', '/api/phone');
  } catch {
    state.phone = { on: false, addresses: [], paused: false, devices: [] };
  }
  return state.phone;
}

// renewPhoneCode makes a new code: the old one lets no new phone in; the phones signed in
// stay in (ADR-0034).
export async function renewPhoneCode(): Promise<PhoneStatus> {
  return (state.phone = await postJSON<PhoneStatus>('/api/phone/code', {}));
}

// pausePhone pauses or resumes the phone's access.
export async function pausePhone(paused: boolean): Promise<PhoneStatus> {
  return (state.phone = await sendJSON<PhoneStatus>('POST', paused ? '/api/phone/pause' : '/api/phone/resume'));
}

// renamePhone gives a phone signed in the owner's name for it.
export async function renamePhone(id: string, name: string): Promise<PhoneStatus> {
  return (state.phone = await sendJSON<PhoneStatus>('PATCH', `/api/phone/devices/${encodeURIComponent(id)}`, { name }));
}

// signOutPhone signs a phone out; without an id, every phone.
export async function signOutPhone(id?: string): Promise<PhoneStatus> {
  const url = id ? `/api/phone/devices/${encodeURIComponent(id)}` : '/api/phone/devices';
  return (state.phone = await sendJSON<PhoneStatus>('DELETE', url));
}

// loadCovers fills state.covers with every cover and its size (ADR-0039); on failure there
// are none, as with the thumbnails.
export async function loadCovers(): Promise<CoverList> {
  try {
    state.covers = await api<CoverList>('GET', '/api/covers');
  } catch {
    state.covers = { low_below: 0, covers: {} };
  }
  return state.covers;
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
