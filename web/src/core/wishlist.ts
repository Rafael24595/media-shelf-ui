// The wishlist without the DOM (ADR-0022): its state in the URL, which wishes the list shows
// and in what order, the form's draft, the item a purchase starts from, the duplicates of a
// new wish, links by their site, and the figures of the summary. views/wishlist.ts draws it.

import type { Fields, Item } from './api-types.js';
import { fold, list } from './dom.js';
import { MEDIA_SINGULAR } from './labels.js';
import { mediaKeys, schema } from './model.js';
import { state } from './state.js';
import { mediaOfSlug, slugOf } from './urls.js';

export const WISH_STATUS_LABELS: Record<string, string> = { wanted: 'Wanted', acquired: 'Acquired', discarded: 'Discarded' };

export const PRIORITY_LABELS: Record<string, string> = { high: 'High', normal: 'Normal', low: 'Low' };

const PRIORITY_ORDER: Record<string, number> = { high: 0, normal: 1, low: 2 };

// WishView is the state of the wishlist's list, as the URL says it (parseWishlist).
export interface WishView {
  q: string;
  status: string;   // wanted (default), acquired, discarded; '' for all
  media: string;    // media type; '' for any
  priority: string; // '' for any
}

// The list's state lives in the URL: q, status=wanted|acquired|discarded|all (default
// wanted), media=<collection slug>, priority=high|normal|low. Unknown values are ignored.
export function parseWishlist(params: URLSearchParams): WishView {
  const st = params.get('status');
  const priority = params.get('priority') || '';
  return {
    q: params.get('q') || '',
    status: st === 'all' ? '' : st && WISH_STATUS_LABELS[st] ? st : 'wanted',
    media: mediaOfSlug(params.get('media') || '') || '',
    priority: PRIORITY_LABELS[priority] ? priority : '',
  };
}

export function wishlistQuery(v: WishView): string {
  const p = new URLSearchParams();
  if (v.q) p.set('q', v.q);
  if (v.status !== 'wanted') p.set('status', v.status || 'all');
  if (v.media) p.set('media', slugOf(v.media));
  if (v.priority) p.set('priority', v.priority);
  const s = p.toString();
  return s ? '?' + s : '';
}

// filterWishes gives the wishes that pass the filters, by priority, then the most recently
// noted first. The search looks in the id, title, creator, edition and notes.
export function filterWishes(wishes: Item[], v: WishView): Item[] {
  const q = fold(v.q.trim());
  return wishes
    .filter((w) =>
      (!v.status || w.status === v.status) &&
      (!v.media || w.media_type === v.media) &&
      (!v.priority || w.priority === v.priority) &&
      (!q || fold([w.id, w.original_title, w.creator, w.edition, w.notes].join(' ')).includes(q)))
    .sort((a, b) =>
      (PRIORITY_ORDER[a.priority ?? ''] ?? 9) - (PRIORITY_ORDER[b.priority ?? ''] ?? 9) ||
      (b.created ?? '').localeCompare(a.created ?? '') ||
      b.id.localeCompare(a.id));
}

// siteOf is how a link is shown: its host without "www.", or the link itself when it is not
// a URL.
export function siteOf(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '') || link;
  } catch {
    return link;
  }
}

// readLink is the value of a link typed in the form, or null when it is not an absolute
// http(s) URL. A "|" inside it is encoded, because it separates the links in the file.
export function readLink(typed: string): string | null {
  const value = typed.trim().replace(/\|/g, '%7C');
  if (/\s/.test(value)) return null;
  try {
    const u = new URL(value);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? value : null;
  } catch {
    return null;
  }
}

// wantedEdition says what edition a wish asks for, in one line: platforms or formats, then
// the edition; '' when any will do.
export function wantedEdition(w: Fields): string {
  const kinds = list(w.platform).length ? list(w.platform) : list(w.formats);
  return [kinds.join(' or '), w.edition ?? ''].filter(Boolean).join(' · ');
}

const DRAFT_FIELDS = ['media_type', 'original_title', 'creator', 'release_date', 'formats', 'platform', 'edition', 'priority', 'links', 'notes'];

// wishDraft is what the wish form edits: a copy of the wish, or a new one (a movie, normal
// priority, or the media type the list is filtered by).
export function wishDraft(w: Item | null | undefined, media = ''): Fields {
  if (w) return Object.fromEntries(DRAFT_FIELDS.map((k) => [k, w[k] ?? '']));
  const draft: Fields = Object.fromEntries(DRAFT_FIELDS.map((k) => [k, '']));
  draft.media_type = media || mediaKeys()[0] || '';
  draft.priority = 'normal';
  return draft;
}

// changedWishFields are the fields of the draft that differ from the wish, trimmed; every
// field for a new one.
export function changedWishFields(draft: Fields, w: Item | null | undefined): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(draft)) {
    const value = (v || '').trim();
    if (!w || value !== (w[k] || '')) out[k] = value;
  }
  return out;
}

// changeMedia sets the media type of a draft and drops the formats and platforms the new
// type does not have; it returns the values dropped, so the form can say so.
export function changeMedia(draft: Fields, media: string): string[] {
  draft.media_type = media;
  const allowed = schema().media_types[media]?.formats ?? [];
  const formats = list(draft.formats);
  const dropped = formats.filter((f) => !allowed.includes(f));
  draft.formats = formats.filter((f) => allowed.includes(f)).join('|');
  if (media !== 'video_game' && draft.platform) {
    dropped.push(...list(draft.platform));
    draft.platform = '';
  }
  return dropped;
}

// acquirePrefill is the new item a purchase starts from: what the wish knows of the work,
// its format and platform when it names exactly one, and its edition as the edition title.
export function acquirePrefill(w: Fields): Fields {
  const prefill: Fields = {};
  for (const k of ['original_title', 'creator', 'release_date']) if (w[k]) prefill[k] = w[k] ?? '';
  for (const k of ['formats', 'platform']) if (list(w[k]).length === 1) prefill[k] = w[k] ?? '';
  if (w.edition) prefill.edition_title = w.edition;
  return prefill;
}

// titleKey compares titles of the same media type as the server does (validate.TitleKey):
// the media type and the title, ignoring case and surrounding spaces.
export const titleKey = (media: string, title: string | undefined): string => `${media}|${(title ?? '').trim().toLowerCase()}`;

// duplicatesOf finds what a wish being saved would repeat: owned items and other wanted
// wishes with its media type and title.
export function duplicatesOf(draft: Fields, selfId = ''): { owned: string[]; wanted: string[] } {
  const media = draft.media_type ?? '';
  const key = titleKey(media, draft.original_title);
  if (!(draft.original_title ?? '').trim()) return { owned: [], wanted: [] };
  const owned = (state.data[media]?.items ?? []).filter((it) => titleKey(media, it.original_title) === key).map((it) => it.id);
  const wanted = (state.wishlist?.items ?? [])
    .filter((w) => w.id !== selfId && w.status === 'wanted' && titleKey(w.media_type ?? '', w.original_title) === key)
    .map((w) => w.id);
  return { owned, wanted };
}

// duplicateWarning is the question asked before saving a wish that repeats something, or
// null when it repeats nothing.
export function duplicateWarning({ owned, wanted }: { owned: string[]; wanted: string[] }): string | null {
  const parts = [];
  if (owned.length) parts.push(`you already own it (${owned.join(', ')})`);
  if (wanted.length) parts.push(`it is already wanted (${wanted.join(', ')})`);
  return parts.length ? `This title is already in the shelf: ${parts.join(' and ')}. Save the wish anyway?` : null;
}

// WishSummary is the wishlist's card of the summary: the wanted wishes, by priority.
export interface WishSummary {
  wanted: number;
  byPriority: { priority: string; count: number }[];
}

export function wishSummary(): WishSummary {
  const wanted = (state.wishlist?.items ?? []).filter((w) => w.status === 'wanted');
  return {
    wanted: wanted.length,
    byPriority: Object.keys(PRIORITY_LABELS)
      .map((priority) => ({ priority, count: wanted.filter((w) => w.priority === priority).length }))
      .filter((p) => p.count > 0),
  };
}

// wishMediaLabel is the singular name of a wish's media type, for its card.
export const wishMediaLabel = (media: string | undefined): string => (media && MEDIA_SINGULAR[media]) || media || '';
