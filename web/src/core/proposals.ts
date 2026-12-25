// Review requests and their proposals (ADR-0008) without the DOM: which requests are still
// active, how a request and an operation are described, and which operations can be applied
// together. views/proposals.ts draws them.

import type { Operation, Request, RequestStatus, Result } from './api-types.js';
import { label, MEDIA_SINGULAR, OP_STATUS, plural, REASON_LABELS, REQ_KIND, REQ_STATUS } from './labels.js';
import { findItem } from './model.js';
import { state } from './state.js';
import { wantedEdition } from './wishlist.js';
import { shownTitle } from './titles.js';

// Activity is what a request with its reviewer shows on its card (reviewerActivity); '' for
// one that is not with its reviewer.
export type Activity = '' | 'queued' | 'working' | 'stalled';

// Limits are how long a reviewer may go on, in seconds, as GET /api/requests reports them:
// review is the notifiers' time limit (review_limit_seconds), heartbeat how long a reviewer
// that beats may go without beating (heartbeat_grace_seconds). Absent or 0: no limit.
export interface Limits {
  review?: number;
  heartbeat?: number;
}

// Watch is how a request with its reviewer is watched (reviewerWatch): since is the time it
// counts from, allowed how many seconds it may go on from then (0: no limit), and beating
// when since is the reviewer's last heartbeat.
export interface Watch {
  since: Date;
  allowed: number;
  beating: boolean;
}

// text looks key up in a table of labels, or gives key itself when the table does not have it.
const text = (table: Record<string, string>, key: string | undefined): string => (key && table[key]) || key || '';

const WITH_REVIEWER: readonly RequestStatus[] = ['pending', 'in_progress'];

// splitRequests separates the requests that still need something (proposed, waiting, broken,
// or failed and not retried yet) from the history.
export function splitRequests(requests: Request[]): { open: Request[]; closed: Request[] } {
  const isOpen = (r: Request): boolean => ['proposed', 'pending', 'in_progress'].includes(r.status) || !!r.problem || (r.status === 'failed' && !r.superseded_by);
  return { open: requests.filter(isOpen), closed: requests.filter((r) => !isOpen(r)) };
}

// cardSignature is what a request's card shows that a poll can change: the request (not its
// heartbeat, which only moves the note the poll refreshes, ADR-0016), whether it is in the
// list of open ones and what its reviewer is doing. A card whose signature is unchanged is
// left as it is, with the reader's scroll, open sections, ticks and comment.
export function cardSignature(r: Request, active: boolean, activity: Activity): string {
  const { heartbeat_at: _, ...rest } = r;
  return JSON.stringify([rest, active, activity]);
}

// reviewerSince is when a request reached its reviewer state: taken (claimed_at) while in
// progress, sent (created) while pending; null when the file does not say.
export function reviewerSince(r: Request): Date | null {
  const at = r.status === 'in_progress' ? r.claimed_at || r.created : r.created;
  return dateOf(at);
}

function dateOf(at: string | undefined): Date | null {
  const date = at ? new Date(at) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

// reviewerWatch mirrors the server's Watch (ADR-0016): how a request with its reviewer is
// watched, given limits = { review: review_limit_seconds, heartbeat: heartbeat_grace_seconds }.
// A reviewer that beats (heartbeat_at, in progress) is allowed limits.heartbeat since its last
// beat; any other request limits.review since reviewerSince. allowed 0: never stalled. Null
// when the request is not with its reviewer or the file does not say when.
export function reviewerWatch(r: Request, limits: Limits = {}): Watch | null {
  if (r.problem || !WITH_REVIEWER.includes(r.status)) return null;
  const beat = r.status === 'in_progress' ? dateOf(r.heartbeat_at) : null;
  if (beat) return { since: beat, allowed: limits.heartbeat || 0, beating: true };
  const since = reviewerSince(r);
  return since ? { since, allowed: limits.review || 0, beating: false } : null;
}

// reviewerActivity tells what a request that is still with its reviewer shows on its card:
// queued (pending: nobody has taken it yet), working (in progress) or stalled: past what
// reviewerWatch allows (the reviewer stopped beating, or one that does not beat has had it for
// longer than the notifiers' time limit, by which a reviewer they run has been stopped), so
// nobody is working on it any more. '' for the rest.
export function reviewerActivity(r: Request, now = new Date(), limits: Limits = {}): Activity {
  if (r.problem || !WITH_REVIEWER.includes(r.status)) return '';
  const watch = reviewerWatch(r, limits);
  if (watch && watch.allowed > 0 && now.getTime() - watch.since.getTime() > watch.allowed * 1000) return 'stalled';
  return r.status === 'pending' ? 'queued' : 'working';
}

// LOCALE formats the dates and times shown: English, day before month and a 24-hour clock.
export const LOCALE = 'en-GB';

// clock says when date was, to follow "since": "22:55", or "2/12/2026 at 22:55" when it is
// not today.
function clock(date: Date, now: Date): string {
  const time = date.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === now.toDateString() ? time : `${date.toLocaleDateString(LOCALE)} at ${time}`;
}

// ago says how long ago in whole minutes ("3 min ago"), or "less than 1 min ago".
export function ago(since: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - since.getTime()) / 60000);
  return minutes < 1 ? 'less than 1 min ago' : `${minutes} min ago`;
}

const minutes = (seconds: number): string => `${Math.round(seconds / 60)} min`;

// activityNote adds under the head of the card what its status chip does not say: since when
// (and how long ago, with the last heartbeat; the page refreshes it), and for a stalled request
// that it will not move on its own and what to do.
export function activityNote(r: Request, activity: Activity, now: Date, limits: Limits = {}): string {
  const since = reviewerSince(r);
  const at = since ? ` since ${clock(since, now)}` : '';
  const watch = reviewerWatch(r, limits);
  if (activity === 'queued' || activity === 'working') {
    const parts = since ? [`Since ${clock(since, now)} (${ago(since, now)})`] : [];
    if (activity === 'queued') parts.push('no reviewer has taken it yet');
    if (watch?.beating) parts.push(`last heartbeat ${ago(watch.since, now)}`);
    return parts.length ? `${parts.join(' · ')}.` : '';
  }
  if (activity !== 'stalled') return '';
  if (watch?.beating) {
    return `No heartbeat from the reviewer since ${clock(watch.since, now)}, more than ${minutes(watch.allowed)}: it was probably stopped and will not finish it. Mark it as failed to retry or delete it.`;
  }
  const limit = minutes(watch?.allowed || 0);
  return r.status === 'pending'
    ? `No reviewer${at}, longer than the notifier's limit (${limit}): nobody will take it. Mark it as failed to retry it, or cancel it.`
    : `No answer${at}, longer than the notifier's limit (${limit}): the reviewer was probably stopped and will not finish it. Mark it as failed to retry or delete it.`;
}

// waitingForReviewer tells whether some request is still with a working reviewer (pending or
// in progress and not stalled), so its proposal may arrive at any moment.
export const waitingForReviewer = (requests: Request[], now = new Date(), limits: Limits = {}): boolean =>
  requests.some((r) => ['queued', 'working'].includes(reviewerActivity(r, now, limits)));

// pollText is the line under the title while the page checks for proposals: how many
// requests are with a working reviewer (as of checked) and when they were last read, or that
// it is paused (it does not ask while the drawer is open). Empty when nobody is waiting.
export function pollText(requests: Request[], checked: Date | undefined, paused: boolean, limits: Limits = {}): string {
  const waiting = requests.filter((r) => ['queued', 'working'].includes(reviewerActivity(r, checked, limits))).length;
  if (!waiting || !checked) return '';
  const time = checked.toLocaleTimeString(LOCALE);
  return paused
    ? `Paused while the item is open · last checked ${time}`
    : `Waiting for the reviewer (${waiting}) · last checked ${time}`;
}

export const closedStatus = (r: Request): boolean => ['applied', 'rejected', 'failed'].includes(r.status) || !!r.problem;

// statusTone is the chip colour of a request status.
export function statusTone(status: RequestStatus): '' | 'warn' | 'ok' | 'err' {
  if (status === 'proposed') return 'warn';
  if (status === 'applied') return 'ok';
  if (status === 'failed' || status === 'rejected') return 'err';
  return '';
}

// resultTone and resultText describe the outcome of an operation of a closed proposal.
export const resultTone = (status: string): '' | 'ok' | 'err' => (status === 'applied' ? 'ok' : status === 'not_selected' ? '' : 'err');

export const resultText = (res: Result): string => `${text(OP_STATUS, res.status)}${res.id && res.status === 'applied' ? ' · ' + res.id : ''}`;

// requestSummary says what a new request asks for.
export function requestSummary(kind: string, photos: string[], entries: string[]): string {
  return `${text(REQ_KIND, kind)}${photos.length ? ` · ${plural(photos.length, 'photo', 'photos')}` : ''}${entries.length ? ` · ${entries.join(', ')}` : ''}`;
}

// canSendRequest tells whether a request has something to look at: photos or entries, or,
// for a wish request, a note (media-shelf ADR-0020).
export const canSendRequest = (kind: string, photos: string[], entries: string[], note = ''): boolean =>
  photos.length > 0 || entries.length > 0 || (kind === 'wish' && note.trim() !== '');

// busyWith names, for each photo a catalog request would look at, or each entry a review
// request would, the active request of the same kind already looking at it: the server
// refuses to ask twice (ADR-0038). Other kinds are never busy. Mirrors requests.Busy.
export function busyWith(list: Request[], kind: string, photos: string[], entries: string[]): Map<string, Request> {
  const out = new Map<string, Request>();
  if (kind !== 'catalog' && kind !== 'review') return out;
  const asked = kind === 'catalog' ? photos : entries;
  for (const r of list) {
    if (r.kind !== kind || r.problem || !['pending', 'in_progress', 'proposed'].includes(r.status)) continue;
    const held = kind === 'catalog' ? r.photos : r.entries;
    for (const a of asked) if (!out.has(a) && held.includes(a)) out.set(a, r);
  }
  return out;
}

// busyText says why a photo or entry cannot be asked about again.
export const busyText = (name: string, r: Request): string =>
  `${name} is already in ${r.id} (${text(REQ_STATUS, r.status).toLowerCase()}): apply or reject that request, or wait for its reviewer, before asking again`;

// toggled adds name to the chosen photos, or takes it out, keeping the order they were
// offered in.
export function toggled(offered: string[], chosen: Iterable<string>, name: string): string[] {
  const next = new Set(chosen);
  if (next.has(name)) next.delete(name); else next.add(name);
  return offered.filter((n) => next.has(n));
}

const ENTRY_FIELDS: Record<string, string> = {
  status: 'Status', resolution: 'Resolution', related_ids: 'Related ids', photo: 'Photos', question: 'Question',
  description: 'Description', notes: 'Notes', reason: 'Reason', candidates: 'Candidates', location: 'Location', media_type: 'Type',
  created: 'Created',
};
export const entryLabel = (f: string): string => text(ENTRY_FIELDS, f);

const WISH_FIELDS: Record<string, string> = {
  status: 'Status', priority: 'Priority', media_type: 'Type', original_title: 'Original title', creator: 'Creator',
  release_date: 'Release date', formats: 'Formats', platform: 'Platform', edition: 'Edition', links: 'Links',
  notes: 'Notes', acquired_id: 'Bought as', closed: 'Closed',
};
const wishLabel = (f: string): string => text(WISH_FIELDS, f);

// OperationDescription is what the owner reads about one proposed operation (describeOperation).
export interface OperationDescription {
  verb: string;                // in bold
  title: string;
  detail: string;
  description: string | null;  // of a new review entry
  question: string;            // of a new review entry
  changes: { field: string; from: string; to: string }[] | null;
  fields: { name: string; value: string }[] | null; // the non-empty fields of a new row or entry
  why: string;
  evidence: { text: string; url: string }[];         // url when the text is a link
}

// refNames names the ${ref} of each operation that creates something, for the owner: the id
// it was given once applied (results), otherwise what it creates and the number of the
// operation that does ("[new movie #1]"); the title is on that operation.
export function refNames(ops: Operation[], results: Result[] = []): Map<string, string> {
  const applied = new Map(results.filter((x) => x.status === 'applied' && x.id).map((x) => [x.index, x.id ?? '']));
  const names = new Map<string, string>();
  ops.forEach((op, i) => {
    if (!op.ref) return;
    const what = op.op === 'add_entry' ? 'review entry' : op.op === 'add_wish' ? 'wish' : text(MEDIA_SINGULAR, op.media).toLowerCase() || 'row';
    names.set(op.ref, applied.get(i) || `[new ${what} #${i + 1}]`);
  });
  return names;
}

// withRefs writes the ${ref} in a value with their names (refNames); unknown ones stay as they are.
export const withRefs = (value: string, refs: Map<string, string>): string =>
  value.replace(/\$\{([A-Za-z0-9_-]+)\}/g, (whole, ref: string) => refs.get(ref) ?? whole);

// describeOperation is what the owner reads about one proposed operation: a line saying what
// it does (verb in bold, then title and detail), the description and question of a new entry,
// the changed fields, every field of a new row or entry, and why; a reference to a row the
// same proposal creates (${t1}) is written with its name (refNames).
export function describeOperation(op: Operation, refs: Map<string, string> = new Map()): OperationDescription {
  const d = describe(op);
  const named = (v: string) => withRefs(v, refs);
  return {
    ...d, verb: named(d.verb), title: named(d.title), detail: named(d.detail),
    description: d.description === null ? null : named(d.description), question: named(d.question),
    changes: d.changes && d.changes.map((c) => ({ ...c, from: named(c.from), to: named(c.to) })),
    fields: d.fields && d.fields.map((f) => ({ ...f, value: named(f.value) })),
  };
}

function describe(op: Operation): OperationDescription {
  const media = text(MEDIA_SINGULAR, op.media);
  const rowLabel = (k: string): string => label(op.media, k);
  const changes = (labelFor: (f: string) => string) =>
    Object.entries(op.changes || {}).map(([f, c]) => ({ field: labelFor(f), from: c.from || '', to: c.to || '' }));
  const fields = (f: Record<string, string>, labelFor: (k: string) => string) =>
    Object.entries(f).filter(([, v]) => v).map(([k, v]) => ({ name: labelFor(k), value: v }));
  const d: OperationDescription = {
    verb: '', title: '', detail: '', description: null, question: '', changes: null, fields: null,
    why: op.why || '',
    evidence: (op.evidence || []).map((text) => ({ text, url: /^https?:\/\//.test(text) ? text : '' })),
  };
  switch (op.op) {
    case 'add_row': {
      // a new row is never reviewed, whatever the proposal says (ADR-0036): not worth a line
      const { reviewed: _, ...f } = op.fields || {};
      const named = shownTitle({ id: '', ...f }, op.media);
      const detail = [f.original_title && f.original_title !== named ? f.original_title : '', f.formats || f.platform || ''];
      return {
        ...d, verb: `Add ${media.toLowerCase()}: `, title: named || '(untitled)',
        detail: detail.filter(Boolean).map((x) => ` · ${x}`).join(''), fields: fields(f, rowLabel),
      };
    }
    case 'update_row': {
      const it = findItem(op.id ?? '')?.item;
      const title = it ? ` · ${shownTitle(it)}` : '';
      // photos alone are linked to the row, which stays as it is (media-shelf ADR-0027)
      if (!Object.keys(op.changes ?? {}).length && op.photos?.length) {
        return { ...d, verb: `Link photos to ${op.id}`, title, detail: ` · ${op.photos.join(', ')}` };
      }
      return { ...d, verb: `Change ${op.id}`, title, changes: unreviewing(changes(rowLabel), it, rowLabel('reviewed')) };
    }
    case 'add_entry': {
      const f = op.fields || {};
      return {
        ...d, verb: 'New review entry: ', title: text(REASON_LABELS, f.reason),
        description: f.description || '', question: f.question || '', fields: fields(f, entryLabel),
      };
    }
    case 'update_entry': {
      const to = op.changes?.status?.to;
      const verb = to === 'resolved' ? 'Resolve' : to === 'discarded' ? 'Discard' : 'Change';
      return { ...d, verb: `${verb} ${op.id}`, changes: changes(entryLabel) };
    }
    case 'add_wish': {
      const f = op.fields || {};
      const detail = [text(MEDIA_SINGULAR, f.media_type), wantedEdition(f)];
      return {
        ...d, verb: 'Add wish: ', title: f.original_title || '(untitled)',
        detail: detail.filter(Boolean).map((x) => ` · ${x}`).join(''), fields: fields(f, wishLabel),
      };
    }
    case 'update_wish': {
      const to = op.changes?.status?.to;
      const verb = to === 'acquired' ? 'Close as bought' : to === 'discarded' ? 'Discard' : 'Change';
      const w = state.wishlist?.items.find((x) => x.id === op.id);
      return { ...d, verb: `${verb} ${op.id}`, title: w ? ` · ${w.original_title}` : '', changes: changes(wishLabel) };
    }
    default:
      return { ...d, title: `Unknown operation: ${op.op}`, why: '', evidence: [] };
  }
}

// unreviewing is the changes of an update_row as applying leaves them: the row is no longer
// reviewed (ADR-0036). A change of the mark the proposal makes says false; a row reviewed now
// gets the line that says it loses the mark; one not reviewed has nothing to lose.
export function unreviewing(list: { field: string; from: string; to: string }[], row: Record<string, string> | undefined, field: string): { field: string; from: string; to: string }[] {
  const others = list.filter((c) => c.field !== field);
  const own = list.find((c) => c.field === field);
  const from = row?.reviewed ?? own?.from ?? ''; // the row as it is, when it is known
  return from === 'true' ? [...others, { field, from: 'true', to: 'false' }] : others;
}

// dependencies lists, for each operation, the operations whose ${ref} it uses.
export function dependencies(ops: Operation[]): number[][] {
  const refOf = new Map<string, number>();
  ops.forEach((op, i) => { if (op.ref) refOf.set(op.ref, i); });
  return ops.map((op) => [...JSON.stringify([op.id, op.fields, op.changes]).matchAll(/\$\{([A-Za-z0-9_-]+)\}/g)]
    .map((m) => refOf.get(m[1] ?? '')).filter((i): i is number => i !== undefined));
}

// resolveSelection settles which operations can be applied: one that uses another's ${ref} is
// disabled (and unticked) while that one is not ticked, and ticked again when it is, if it
// was ticked before. Operations whose check failed (usable[i] false) stay as they are.
// checked is changed in place; autoOff remembers the operations unticked here, between calls.
// Returns, for each operation, the operation that blocks it, or undefined.
export function resolveSelection(usable: boolean[], deps: number[][], checked: boolean[], autoOff: Set<number>): (number | undefined)[] {
  const blockedBy: (number | undefined)[] = deps.map(() => undefined);
  // a chain of references settles in at most one pass per operation
  for (let pass = 0; pass < deps.length; pass++) {
    deps.forEach((ds, i) => {
      if (!usable[i]) return;
      const blocked = ds.find((d) => !checked[d]);
      blockedBy[i] = blocked;
      if (blocked !== undefined) {
        if (checked[i]) autoOff.add(i);
        checked[i] = false;
      } else if (autoOff.delete(i)) {
        checked[i] = true;
      }
    });
  }
  return blockedBy;
}

// FileLine is a line of a request's file as the card shows it (ADR-0042): its number, its
// text and whether reading the file failed there.
export interface FileLine {
  n: number;
  text: string;
  bad: boolean;
}

// fileLines splits a request's file into its lines, marking the line where reading it failed
// (0: not known).
export function fileLines(text: string, badLine = 0): FileLine[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return lines.map((t, i) => ({ n: i + 1, text: t, bad: i + 1 === badLine }));
}
