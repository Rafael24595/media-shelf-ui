// Deleting photos, without the DOM (ADR-0037): what the owner is asked before a photo goes to
// the trash, or told when it cannot.

import type { DeletedImage, PhotoUses, Trashed } from './api-types.js';
import { plural, REQ_STATUS, STATUS_LABELS } from './labels.js';
import { schema } from './model.js';
import { state } from './state.js';
import { itemHref } from './urls.js';
import { shownTitle } from './titles.js';

const use = (u: { id: string; status: string }, labels: Record<string, string>): string => `${u.id} (${(labels[u.status] || u.status).toLowerCase()})`;

// blockedText says why a photo cannot be deleted: the requests that still need it.
export function blockedText(name: string, uses: PhotoUses): string {
  const ids = uses.requests.filter((r) => r.blocks).map((r) => use(r, REQ_STATUS));
  return `${name} cannot be deleted: ${ids.length > 1 ? 'the requests' : 'the request'} ${ids.join(', ')} still ${ids.length > 1 ? 'need' : 'needs'} it. Decide, reject or delete ${ids.length > 1 ? 'them' : 'it'} first.`;
}

// deleteQuestion is what the owner confirms before a photo goes to the trash: the entries it
// will be taken out of, the decided requests that keep its name, and the way back.
export function deleteQuestion(name: string, uses: PhotoUses, folder?: string): string {
  // the folder is named only when it tells the photo apart from its namesake
  const where = uses.namesake && folder !== undefined ? ` (${FOLDER_NAMES[folder] ?? folder})` : '';
  const lines = [`Move ${name}${where} to the trash?`];
  if (uses.namesake) {
    // another photo keeps the name, and the entries keep it too (ADR-0080)
    lines.push('Another photo, in another folder, has the same name: it stays, and so do the entries that name it.');
    lines.push('It can be restored from the photo trash, at the end of Photos, once the other is gone.');
    return lines.join('\n\n');
  }
  if (uses.entries.length) {
    lines.push(`It will be taken out of ${plural(uses.entries.length, 'entry', 'entries')}: ${uses.entries.map((e) => use(e, STATUS_LABELS)).join(', ')}.`);
  }
  const kept = uses.requests.filter((r) => !r.blocks);
  if (kept.length) lines.push(`${plural(kept.length, 'decided request keeps', 'decided requests keep')} its name: ${kept.map((r) => r.id).join(', ')}.`);
  lines.push(uses.entries.length
    ? 'It can be restored from the photo trash, at the end of Photos; the entries do not get it back.'
    : 'It can be restored from the photo trash, at the end of Photos.');
  return lines.join('\n\n');
}

// trashSize is how many photos the trash holds and how much they take.
export function trashSize(list: { size?: number }[]): { count: number; bytes: number } {
  return { count: list.length, bytes: list.reduce((n, t) => n + (t.size || 0), 0) };
}

// formatBytes writes a size as people read it: 820 KB, 12.4 MB, 340 MB, 1.2 GB.
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  for (; v >= 1024 && i < units.length - 1; i++) v /= 1024;
  const decimal = v < 10 || (i > 0 && v < 100); // 9.5 KB, 820 KB, 12.4 MB, 340 MB
  return `${decimal ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

// trashText says what the trash holds: "empty", or "3 photos · 12.4 MB" (of what: one and
// many).
export function trashText(list: { size?: number }[], one = 'photo', many = 'photos'): string {
  const { count, bytes } = trashSize(list);
  return count ? `${plural(count, one, many)} · ${formatBytes(bytes)}` : 'empty';
}

// deletedThumbURL and deletedURL are an image removed from an item, reduced and whole (ADR-0041).
export const deletedThumbURL = (d: DeletedImage): string => `/api/deleted-images/thumb?path=${encodeURIComponent(d.path)}&v=${encodeURIComponent(d.modified)}`;
export const deletedURL = (d: DeletedImage): string => `/api/deleted-images/image?path=${encodeURIComponent(d.path)}`;

// trashThumbURL and trashURL are a photo of the trash, reduced and whole.
export const trashThumbURL = (t: Trashed): string => `/api/trash/thumb?path=${encodeURIComponent(t.path)}&v=${encodeURIComponent(t.modified)}`;
export const trashURL = (t: Trashed): string => `/api/trash/photo?path=${encodeURIComponent(t.path)}`;

// FOLDER_NAMES name the folders a photo can be in, as Photos titles them.
export const FOLDER_NAMES: Record<string, string> = {
  pending: 'Waiting to be cataloged', review: 'Review', 'pending/processed': 'Cataloged', 'review/processed': 'Review closed',
  wishlist: 'Wishlist', 'wishlist/processed': 'Wishlist done', '': 'Photo folder',
};

// deletedFrom is the item a removed image was taken from, as the trash names it and links to
// it: its id and title, and its page; just the id when the item is not loaded or is gone.
export function deletedFrom(d: DeletedImage): { text: string; href: string | null } {
  const media = Object.entries(schema().media_types).find(([, mt]) => d.id.startsWith(mt.id_prefix + '-'))?.[0];
  const item = media ? state.data[media]?.items.find((it) => it.id === d.id) : undefined;
  return { text: item ? `From ${d.id} · ${shownTitle(item, media)}` : `From ${d.id}`, href: media && item ? itemHref(media, d.id) : null };
}

// undoneText tells that an undo put a photo back (ADR-0066): the entries it was taken out of do
// not get it back, as the question said.
export const undoneText = (name: string, folder: string, entries: string[]): string =>
  `${name} is back in ${FOLDER_NAMES[folder] ?? folder}` + (entries.length ? `, but not in ${entries.join(', ')}: add it there again if it belongs` : '');

// notUndoneText tells why an undo failed; the photo or image is still in its trash, where it
// can be restored by hand (ADR-0066).
export const notUndoneText = (name: string, why: string, where: 'photo' | 'image'): string =>
  `${name} could not come back: ${why}. It is still in the ${where} trash, at the end of Photos`;
