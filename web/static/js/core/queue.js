// The review queue without the DOM: its state in the URL, which entries the list shows, the
// photos of review/ that belong to an entry or to none (ADR-0006), and the entry form's
// draft. views/queue.js draws it.

import { fold, list } from './dom.js';
import { STATUS_LABELS } from './labels.js';
import { findItem } from './model.js';
import { state } from './state.js';
import { mediaOfSlug, slugOf } from './urls.js';

// a photo whose name starts with an entry id belongs to that entry
export const ENTRY_PREFIX = /^(REV-\d{4})(?!\d)/;

const entryOfPhoto = (name) => name.match(ENTRY_PREFIX)?.[1];

// The queue state lives in the URL too: q, status=open|resolved|discarded|all (default open),
// reason=<reason>, media=<collection slug>. Changes replace the history entry.
export function parseQueue(params) {
  const reasons = Object.keys(state.schema.review_queue.reasons);
  const st = params.get('status');
  return {
    q: params.get('q') || '',
    status: st === 'all' ? '' : STATUS_LABELS[st] ? st : 'open',
    reason: reasons.includes(params.get('reason')) ? params.get('reason') : '',
    media: mediaOfSlug(params.get('media') || '') || '',
  };
}

export function queueQuery(qs) {
  const p = new URLSearchParams();
  if (qs.q) p.set('q', qs.q);
  if (qs.status !== 'open') p.set('status', qs.status || 'all');
  if (qs.reason) p.set('reason', qs.reason);
  if (qs.media) p.set('media', slugOf(qs.media));
  const s = p.toString();
  return s ? '?' + s : '';
}

// focusEntry is the entry to scroll to when the search is exactly one entry id.
export function focusEntry(q) {
  const id = q.trim();
  return /^REV-\d{4}$/.test(id) ? id : null;
}

// filterEntries gives the entries that pass the filters; the search looks in every field.
export function filterEntries(entries, qs) {
  const q = fold(qs.q.trim());
  return entries.filter((e) =>
    (!qs.status || e.status === qs.status) &&
    (!qs.reason || e.reason === qs.reason) &&
    (!qs.media || e.media_type === qs.media) &&
    (!q || fold(Object.values(e).join(' ')).includes(q)));
}

const reviewPhotos = () => (state.photos?.list || []).filter((p) => p.folder === 'review');

// freshPhotos are the photos in review/ named after the entry that its photo column does
// not list yet; they are added to it when the entry is saved or closed.
export function freshPhotos(entry) {
  const listed = new Set(list(entry.photo));
  return reviewPhotos().filter((p) => entryOfPhoto(p.name) === entry.id && !listed.has(p.name)).map((p) => p.name);
}

// entryPhotos are the photos of an entry: those it lists, then the fresh ones.
export const entryPhotos = (entry) => [...list(entry.photo), ...freshPhotos(entry)];

// unassignedPhotos are the photos in review/ that no entry lists or is named after.
export function unassignedPhotos(entries) {
  const listed = new Set(entries.flatMap((e) => list(e.photo)));
  const ids = new Set(entries.map((e) => e.id));
  return reviewPhotos().filter((p) => !listed.has(p.name) && !ids.has(entryOfPhoto(p.name))).map((p) => p.name);
}

// entryOption is how an entry is named in a list to choose from.
export function entryOption(e) {
  const text = e.description.length > 60 ? e.description.slice(0, 60) + '…' : e.description;
  return `${e.id} · ${text}`;
}

// relatedRows describes the related ids of an entry: the item when it exists, or null.
export const relatedRows = (e) => list(e.related_ids).map((id) => ({ id, found: findItem(id) }));

// unreviewedRelated are the related rows that exist and are not reviewed yet.
export const unreviewedRelated = (e) =>
  relatedRows(e).filter(({ found }) => found && found.item.reviewed !== 'true').map(({ id }) => id);

// reviewAndResolveLabel is the text of the button that marks those rows reviewed and resolves.
export function reviewAndResolveLabel(ids) {
  return ids.length === 1
    ? `Marcar ${ids[0]} como revisada y resolver`
    : `Marcar ${ids.length} filas como revisadas y resolver`;
}

// groupByMedia splits existing item ids by their media type.
export function groupByMedia(ids) {
  const byMedia = {};
  for (const id of ids) (byMedia[findItem(id).media] ||= []).push(id);
  return byMedia;
}

const DRAFT_FIELDS = ['reason', 'media_type', 'description', 'question', 'candidates', 'related_ids', 'photo', 'location', 'notes'];

// entryDraft is what the entry form edits: a new entry, or an open one with its fresh photos.
export function entryDraft(e) {
  if (!e) return { reason: 'needs_check', media_type: '', description: '', question: '', candidates: '', related_ids: '', photo: '', location: '', notes: '' };
  const draft = Object.fromEntries(DRAFT_FIELDS.map((k) => [k, e[k]]));
  draft.photo = entryPhotos(e).join('|');
  return draft;
}

// changedFields are the fields of the draft that differ from the entry (ignoring the spaces
// around them).
export const changedFields = (draft, e) =>
  Object.fromEntries(Object.entries(draft).filter(([k, v]) => (v || '').trim() !== (e[k] || '')));
