// HTTP access to the server (/api/...) and the loaders that fill state from it.

import { list } from './dom.js';
import { mediaKeys } from './model.js';
import { state } from './state.js';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || body?.error || `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

// listeners called after every successful write, such as the sync bar, which counts the
// local changes again
const writeListeners = [];
export const onWrite = (fn) => writeListeners.push(fn);

export async function api(method, url, body, version) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  if (version) opts.headers['If-Match'] = `"${version}"`;
  const res = await fetch(url, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json);
  if (method !== 'GET') for (const fn of writeListeners) fn();
  return json;
}

export async function loadSchema() {
  state.schema = await api('GET', '/api/schema');
}

export async function loadMedia(media) {
  const c = await api('GET', `/api/items/${media}`);
  state.data[media] = { version: c.version, items: c.items };
  return state.data[media];
}

export async function loadQueue() {
  const c = await api('GET', '/api/queue');
  state.queue = { version: c.version, items: c.items };
  return state.queue;
}

export async function loadPhotos() {
  try {
    const c = await api('GET', '/api/photos');
    state.photos = { configured: c.configured, list: c.photos, byName: new Map(c.photos.map((p) => [p.name, p])) };
  } catch {
    state.photos = { configured: false, list: [], byName: new Map() };
  }
  return state.photos;
}

export async function loadAll() {
  await Promise.all([...mediaKeys().map(loadMedia), loadQueue(), loadPhotos(), loadRequests()]);
}

export async function loadRequests() {
  try {
    state.requests = await api('GET', '/api/requests');
    state.requests.checked = new Date();
  } catch {
    state.requests = { configured: false, notifiers: [], requests: [] };
  }
  state.requests.list = state.requests.requests || [];
  return state.requests;
}

// postJSON sends a request-endpoint call (they need the X-Media-Shelf header).
export async function postJSON(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Media-Shelf': '1' }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || out.message || r.statusText);
  for (const fn of writeListeners) fn();
  return out;
}

// loadThumbs fills state.thumbs with the version of every cover thumbnail, by id (ADR-0017);
// on failure there are none, so no preview is offered rather than one that would fail.
export async function loadThumbs() {
  try {
    state.thumbs = (await api('GET', '/api/thumbs')).thumbs || {};
  } catch {
    state.thumbs = {};
  }
  return state.thumbs;
}
