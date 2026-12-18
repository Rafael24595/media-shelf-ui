// Proposals (/proposals): review requests and their proposals (ADR-0008): apply selected
// operations, reject, retry, delete; and the form that notifies a configured reviewer. The
// markup is in proposals.html, request-card.html, operation.html and request-form.html
// (ADR-0012); what decides what is shown is in core/proposals.ts.

import { closeDrawer, openDrawer } from '../components/drawer.js';
import { dropTarget, openLightbox, photoStrip, uploadButton, uploadPhotos } from '../components/photos.js';
import { loadReport } from '../components/status.js';
import { api, loadAll, loadRequests, postJSON } from '../core/api.js';
import type { AppliedResponse, Check, Operation, Request, RequestCheck, RequestKind, ErrorResponse } from '../core/api-types.js';
import { $, el, toast, valueOf } from '../core/dom.js';
import { forget, keep } from '../core/drafts.js';
import { OP_STATUS, plural, REQ_KIND, REQ_STATUS } from '../core/labels.js';
import { canNotify, dataSignature } from '../core/model.js';
import { photoThumbURL } from '../core/photos.js';
import {
  activityNote, busyText, fileLines, busyWith, canSendRequest, cardSignature, LOCALE, closedStatus, dependencies, describeOperation, pollText, refNames, requestSummary, resolveSelection,
  resultText, resultTone, reviewerActivity, splitRequests, statusTone, toggled, waitingForReviewer, type Limits,
} from '../core/proposals.js';
import { state } from '../core/state.js';
import { Fragment, render } from '../core/template.js';
import { parseRoute, route } from '../core/urls.js';
import { refreshNav, renderNav } from './nav.js';

// requestForm asks a configured reviewer for a catalog, a review or a wish (only offered when
// at least one notifier is configured). Every photo offered is sent unless the owner leaves it
// out; with fixedPhotos they were chosen before (on the Photos page) and are only shown. With
// upload, pictures can be uploaded to that folder from the form and are offered too (a wish
// request's pictures, media-shelf ADR-0020); notePlaceholder replaces the note's hint.
export interface RequestFormOptions {
  kind: RequestKind;
  photos?: string[];
  entries?: string[];
  title: string;
  note?: string;
  retryOf?: string;
  fixedPhotos?: boolean;
  upload?: string;
  notePlaceholder?: string;
  sent?: (request: Request) => void; // after the request is created, before the view is drawn again
}

export function requestForm({
  kind, photos: offered = [], entries = [], title, note: initialNote = '', retryOf = '', fixedPhotos = false, upload = '', notePlaceholder = '', sent,
}: RequestFormOptions): void {
  if (!canNotify() || !state.requests) return;
  const names = state.requests.notifiers;
  let notifier = names[0] ?? '';
  const photos = [...offered];
  // photos or entries an active request of the same kind already has cannot be asked about
  // again (ADR-0038): such photos start left out and cannot be chosen
  const busy = busyWith(state.requests.list, kind, photos, entries);
  let chosen = fixedPhotos ? [...photos] : photos.filter((p) => !busy.has(p));
  const sendBtn = el('button', { class: 'primary', onclick: () => send() }, names.length > 1 ? 'Notify' : `Notify ${names[0]}`);
  let sending = false; // a request on its way
  openDrawer(title, [], [sendBtn, el('button', { onclick: () => closeDrawer() }, 'Cancel')]);
  const form = render('views/request-form').mount($('#drawer .body'));
  const general = form.slot('general');
  const note = form.slot<HTMLTextAreaElement>('note');
  for (const n of names) form.add('notifier', 'option', (o) => o.attr('option', 'value', n).text('option', n));
  const choose = (next: string[]) => { chosen = next; drawPhotos(); };
  const photosLabel = form.slot('photos-label');
  const photosRow = form.slot('photos-row');
  if (notePlaceholder) note.placeholder = notePlaceholder;
  form.on('notifier', 'change', (e) => { notifier = valueOf(e); })
    .prop('note', 'value', initialNote)
    // typing only changes what is asked and whether it can be sent: drawing the photos again
    // on every key made typing lag
    .on('note', 'input', () => drawSummary())
    .on('photos-all', 'click', () => choose(photos.filter((p) => !busy.has(p))))
    .on('photos-none', 'click', () => choose([]))
    .show('notifier-label', names.length > 1).show('notifier-row', names.length > 1)
    .show('photos-choice', !fixedPhotos);
  if (upload && state.photos?.configured) {
    const add = async (files: FileList) => {
      const saved = await uploadPhotos(files, { folder: upload });
      if (!saved.length) return;
      photos.push(...saved.map((p) => p.name));
      choose([...chosen, ...saved.map((p) => p.name)]);
    };
    form.replace('upload', uploadButton('Upload pictures…', add));
    dropTarget(form.slot('upload-row'), add);
  } else {
    form.show('upload-label', false).show('upload-row', false);
  }
  const firstChosen = chosen.length; // busy photos start left out
  state.drawerGuard = () => note.value.trim() !== initialNote.trim() || chosen.length !== firstChosen;

  // what blocks sending: the chosen photos or the entries already asked about
  const blocking = () => [...chosen, ...entries].filter((n) => busy.has(n));
  const busyNotice = el('div', { class: 'notice warn' });
  general.after(busyNotice);

  function drawSummary(): void {
    form.text('what', requestSummary(kind, chosen, entries));
    const blocked = blocking();
    busyNotice.replaceChildren(...blocked.map((n) => el('div', {}, busyText(n, busy.get(n)!))));
    busyNotice.hidden = !blocked.length;
    sendBtn.disabled = sending || blocked.length > 0 || !canSendRequest(kind, chosen, entries, note.value);
  }

  function drawPhotos(): void {
    drawSummary();
    photosLabel.hidden = photosRow.hidden = !photos.length;
    if (!photos.length) return;
    if (!fixedPhotos) form.text('photos-count', `${chosen.length} of ${photos.length} chosen`);
    form.clear('photos');
    photos.forEach((name, i) => form.add('photos', 'photo', (p) => {
      const on = chosen.includes(name);
      p.attr('img', 'src', photoThumbURL(name)).attr('img', 'alt', name)
        .attr('zoom', 'title', 'View ' + name).attr('zoom', 'aria-label', 'View ' + name)
        .on('zoom', 'click', () => openLightbox(photos, i))
        .text('name', name);
      if (fixedPhotos) {
        // a click shows the photo; there is nothing to choose
        p.attr('thumb', 'title', name).on('thumb', 'click', () => openLightbox(photos, i)).show('zoom', false).show('badge', false);
        return;
      }
      const taken = busy.get(name);
      if (taken && !on) {
        // another request has it: shown, not offered
        p.toggle('cell', 'out', true).attr('thumb', 'title', busyText(name, taken))
          .text('name', `${name} · in ${taken.id}`)
          .on('thumb', 'click', () => toast(busyText(name, taken), 'err'))
          .show('badge', false);
        return;
      }
      p.toggle('cell', 'on', on)
        .attr('thumb', 'title', (on ? 'Leave out ' : 'Include ') + name)
        .on('thumb', 'click', () => choose(toggled(photos, chosen, name)))
        .show('badge', on);
    }));
  }

  // send creates the request once: the button stays disabled from the click until the answer,
  // so a second click while it travels cannot create another (wish and other requests are
  // not refused by the server when repeated, ADR-0038)
  async function send(): Promise<void> {
    if (sending) return;
    sending = true;
    const label = sendBtn.textContent;
    sendBtn.disabled = true;
    sendBtn.textContent = 'Sending…';
    general.replaceChildren();
    try {
      const res = await postJSON<{ request: Request }>('/api/requests', { kind, photos: chosen, entries, note: note.value, notifier, retry_of: retryOf });
      state.drawerGuard = null;
      sent?.(res.request);
      toast(`${res.request.id}: ${notifier} notified`);
      await loadRequests();
      state.stale = true;
      closeDrawer({ force: true });
    } catch (err) {
      general.append(el('div', { class: 'notice err' }, 'The request could not be created: ' + message(err)));
      sending = false;
      sendBtn.textContent = label;
      drawSummary();
    }
  }

  drawPhotos();
}

// message is what an error says.
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// operation draws one proposed operation for the owner.
export function operation(op: Operation, refs?: Map<string, string>): Node {
  const d = describeOperation(op, refs);
  const f = render('views/operation');
  f.text('verb', d.verb).text('title', d.title).text('detail', d.detail)
    .text('description', d.description ?? '').text('question', d.question)
    .text('why', d.why);
  for (const c of d.changes || []) {
    f.add('changes', 'change', (row) => row.text('field', c.field).text('from', c.from).text('to', c.to)
      .show('from', Boolean(c.from)).show('from-empty', !c.from).show('to', Boolean(c.to)).show('to-empty', !c.to));
  }
  for (const field of d.fields || []) f.add('field-list', 'field', (row) => row.text('name', field.name).text('value', field.value));
  for (const ev of d.evidence) {
    if (ev.url) f.add('evidence', 'link', (a) => a.text('link', ev.text).href('link', ev.url));
    else f.add('evidence', 'text', (t) => t.text('text', ev.text));
  }
  f.show('verb', Boolean(d.verb)).show('detail', Boolean(d.detail))
    .show('description', d.description !== null).show('question', Boolean(d.question))
    .show('changes', d.changes !== null).show('fields', d.fields !== null)
    .show('why', Boolean(d.why)).show('evidence', d.evidence.length > 0);
  return f.root;
}

// While a request is waiting for its reviewer (pending, in progress), the view asks for the
// requests every POLL_MS and, when they changed, brings the cards up to date one by one
// (refreshProposals): the others stay as they are, with the scroll and what is open, ticked
// or being written. It pauses while the tab is hidden or the drawer is open. The
// line under the title (pollText) says so and when it last asked. Meanwhile, and on any other
// page, the watch (startRequestsWatch) asks every WATCH_MS, with the tab hidden too.
const POLL_MS = 5000;
const WATCH_MS = 60000; // a minute: enough to hear of a proposal, and hidden tabs are throttled to it anyway
let poll: ReturnType<typeof setTimeout> | undefined;

// limits are how long a reviewer may go on (reviewerWatch), as the server reports them.
const limits = (): Limits => ({ review: state.requests?.review_limit_seconds || 0, heartbeat: state.requests?.heartbeat_grace_seconds || 0 });

// showPoll refreshes what changes with time alone: the poll line and the cards' notes.
function showPoll(paused: boolean): void {
  const now = new Date();
  const line = document.querySelector('#view [data-slot="poll-line"]');
  if (line) line.textContent = pollText(state.requests?.list || [], state.requests?.checked, paused, limits());
  for (const r of state.requests?.list || []) {
    const note = document.getElementById(r.id)?.querySelector('[data-slot="activity-note"]');
    if (note) note.textContent = activityNote(r, reviewerActivity(r, now, limits()), now, limits());
  }
}

function schedulePoll(): void {
  clearTimeout(poll);
  if (!waitingForReviewer(state.requests?.list || [], new Date(), limits())) return;
  poll = setTimeout(async () => {
    if (!onProposals()) return;
    if (pollShown()) {
      try { await loadRequests(); } catch { /* try again on the next tick */ }
      // the cards are compared with the requests, not with the last poll: the watch may have
      // loaded them while the tab was hidden
      if (!showRequests()) return;
    }
    showPoll(!$('#drawer').hidden);
    schedulePoll();
  }, POLL_MS);
}

const onProposals = (): boolean => parseRoute(location.pathname, location.search).kind === 'proposals';
// pollShown: the page's own poll is asking (the page shown, the tab visible, no drawer)
const pollShown = (): boolean => onProposals() && !document.hidden && $('#drawer').hidden === true;

// showRequests shows the requests as loaded: on the proposals page, its cards (drawing the
// page whole when it has to, answering false then, as that schedules the next poll); on any
// page, the counts of the navigation bar and the tab's title.
function showRequests(): boolean {
  if (!onProposals()) { refreshNav(); return true; }
  if (!refreshProposals()) {
    state.stale = true;
    route();
    return false;
  }
  return true;
}

// startRequestsWatch asks for the requests every WATCH_MS while one is waiting for its
// reviewer, on any page and with the tab hidden, so that the navigation bar and the tab's
// title count a proposal as soon as it arrives. The proposals page's poll asks more often
// while it is shown; the watch leaves it alone then.
export function startRequestsWatch(): void {
  const tick = async () => {
    if (state.requests?.configured && !pollShown() && waitingForReviewer(state.requests.list, new Date(), limits())) {
      const before = dataSignature();
      try { await loadRequests(); } catch { /* try again on the next tick */ }
      if (dataSignature() !== before) showRequests();
    }
    setTimeout(tick, WATCH_MS);
  };
  setTimeout(tick, WATCH_MS);
}

// signedCard draws a request's card and marks it with what it shows (cardSignature), so that
// a poll can tell whether it has to be drawn again.
function signedCard(r: Request, active: boolean): HTMLElement {
  const drawn = requestCard(r, active);
  const card = (drawn instanceof DocumentFragment ? drawn.querySelector('.qcard') : drawn) as HTMLElement;
  card.dataset.signature = cardSignature(r, active, reviewerActivity(r, new Date(), limits()));
  return card;
}

// refreshProposals brings the drawn view up to date with the requests after a poll, card by
// card: an unchanged card stays where it is; a changed one is drawn again in its place,
// keeping which of its sections were open; the lists follow the new order. It answers false
// when the page has to be drawn whole instead: when a list or the history appears or goes.
function refreshProposals(): boolean {
  const view = $('#view');
  const openList = view.querySelector<HTMLElement>('[data-slot="open"]');
  const closedList = view.querySelector<HTMLElement>('[data-slot="closed"]');
  const requests = state.requests?.configured ? state.requests.list : [];
  const { open, closed } = splitRequests(requests);
  if (!openList || !requests.length || Boolean(closedList) !== closed.length > 0) return false;
  placeCards(openList, open, true);
  if (closedList) {
    placeCards(closedList, closed, false);
    view.querySelector('[data-slot="history-title"]')!.textContent = `History (${closed.length})`;
  }
  renderNav('proposals'); // the count of proposals
  return true;
}

// placeCards makes list hold the cards of requests, in order, reusing the unchanged ones.
function placeCards(list: HTMLElement, requests: Request[], active: boolean): void {
  const now = new Date();
  const cards = requests.map((r) => {
    const old = document.getElementById(r.id);
    if (old?.parentElement === list && old.dataset.signature === cardSignature(r, active, reviewerActivity(r, now, limits()))) return old;
    const card = signedCard(r, active);
    if (old) keepOpenSections(old, card);
    return card;
  });
  for (const child of [...list.children]) if (!cards.includes(child as HTMLElement)) child.remove();
  cards.forEach((card, i) => { if (list.children[i] !== card) list.insertBefore(card, list.children[i] || null); });
}

// keepOpenSections opens in card the sections (<details>) that were open in its old version.
function keepOpenSections(old: Element, card: Element): void {
  const opened = new Set([...old.querySelectorAll<HTMLDetailsElement>('details[data-slot]')].filter((d) => d.open).map((d) => d.dataset.slot));
  for (const d of card.querySelectorAll<HTMLDetailsElement>('details[data-slot]')) if (opened.has(d.dataset.slot)) d.open = true;
}

export function renderProposals(): void {
  const page = render('views/proposals').mount($('#view'));
  const requests = state.requests?.configured ? state.requests.list : [];
  const message = !state.requests?.configured ? 'Proposals live in the photo folder: configure photos_dir.'
    : !requests.length ? 'There are no requests or proposals.' : '';
  const { open, closed } = splitRequests(requests);
  page.text('message', message).show('message', Boolean(message)).show('open', !message);
  for (const r of open) page.append('open', signedCard(r, true));
  if (closed.length) {
    page.text('history-title', `History (${closed.length})`)
      .prop('history', 'open', closed.some((r) => '#' + r.id === location.hash))
      .on('clear-history', 'click', () => {
        const history = splitRequests(state.requests?.list || []).closed; // as it is now, after any poll
        if (confirm(`Delete the ${plural(history.length, 'request', 'requests')} of the history? Their record is lost; the changes applied stay in the data.`)) deleteRequests(history.map((r) => r.id));
      });
    for (const r of closed) page.append('closed', signedCard(r, false));
  }
  page.show('history', closed.length > 0);
  page.text('poll-line', pollText(requests, state.requests?.checked, false, limits()));
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  schedulePoll();
  // coming to the page asks at once when the requests were last read a while ago, instead of
  // waiting for the next poll (or for none, when no reviewer seemed to be working)
  const checked = state.requests?.checked?.getTime() ?? 0;
  if (state.requests?.configured && Date.now() - checked > POLL_MS) {
    loadRequests().then(() => { if (onProposals()) { showRequests(); showPoll(!$('#drawer').hidden); schedulePoll(); } }, () => {});
  }
}

// requestCard draws a request; active is true in the list of open ones, where its proposal
// can be decided and a failed request retried.
export function requestCard(r: Request, active: boolean): Node {
  const card = render('views/request-card');
  const ops = r.proposal?.operations || [];
  const live = r.status === 'proposed' && active;
  const now = new Date();
  const activity = reviewerActivity(r, now, limits());
  const moving = activity === 'queued' || activity === 'working';
  const note = activityNote(r, activity, now, limits());
  card.attr('card', 'id', r.id).text('id', r.id)
    .text('status-text', REQ_STATUS[r.status] || r.status || '?').toggle('status', statusTone(r.status), true)
    .toggle('status', 'working', moving).toggle('activity', activity === 'working' ? 'spinner' : 'pulse', moving)
    .show('activity', moving).text('activity-note', note)
    .toggle('activity-note', 'stalled', activity === 'stalled').show('activity-note', note !== '')
    .text('kind', REQ_KIND[r.kind] || r.kind)
    .text('created', [r.created ? new Date(r.created).toLocaleString(LOCALE) : '', r.created_by].filter(Boolean).join(' · '))
    .text('claimed', `· reviewed by ${r.claimed_by}`)
    .on('delete', 'click', () => {
      if (confirm(`Delete ${r.id}? Its record is lost (proposal, reasons, results); the changes already applied stay in the data.`)) deleteRequests([r.id]);
    })
    .show('kind', Boolean(r.kind)).show('claimed', Boolean(r.claimed_by));
  for (const n of r.notifications || []) {
    card.add('head', 'notification', (c) => c.text('chip', `${n.ok ? '✓' : '✗'} ${n.notifier}`).toggle('chip', n.ok ? 'ok' : 'err', true).attr('chip', 'title', n.message || ''));
  }
  if (r.problem) {
    // a file that cannot be read: only its head and the problem
    card.text('problem', r.problem + (r.problem_line ? ` (line ${r.problem_line})` : ''));
    // the elements themselves: once the card is on the page its fragment is empty
    const raw = card.slot('raw');
    const view = card.slot('view-file');
    card.on('view-file', 'click', () => {
      const open = raw.hidden;
      view.textContent = open ? 'Hide file' : 'View file';
      raw.hidden = !open;
      if (open) void showFile(r, raw);
    });
    for (const part of ['spacer', 'delete', 'note-row', 'entries-row', 'photos', 'failure', 'superseded-row', 'retry-row', 'summary-row', 'live', 'done', 'comment-row', 'cancel-row']) card.show(part, false);
    return card.root;
  }
  const strip = r.photos?.length ? photoStrip(r.photos) : null;
  card.text('note', r.note)
    .text('failure', r.failure)
    .text('superseded', r.superseded_by).href('superseded', `/proposals#${r.superseded_by}`)
    .text('summary', r.proposal?.summary).text('by', ` — ${r.proposal?.by}`)
    .text('done-count', `${plural(ops.length, 'operation', 'operations')}`)
    .text('comment', r.review?.note)
    .replace('photos', ...(strip ? [strip] : []))
    .on('retry', 'click', () => requestForm({
      kind: r.kind, photos: (r.photos || []).filter((n) => state.photos?.byName.has(n)), entries: r.entries || [],
      note: r.note || '', retryOf: r.id, title: `Retry ${r.id}`,
    }))
    .on('cancel', 'click', () => reject(r, ''))
    .on('abandon', 'click', () => abandon(r));
  const entryList = r.kind === 'wish' ? '/wishlist' : '/queue'; // a wish request names wishes
  for (const e of r.entries || []) card.add('entries', 'entry', (a) => a.text('entry', e).href('entry', `${entryList}?status=all&q=${e}`));
  if (!live && ops.length) {
    const results = new Map((r.review?.results || []).map((x) => [x.index, x]));
    const refs = refNames(ops, r.review?.results);
    ops.forEach((op, i) => card.add('done', 'op', (row) => {
      const res = results.get(i);
      row.replace('operation', operation(op, refs));
      if (res) row.text('result', resultText(res)).toggle('result', resultTone(res.status), true).attr('result', 'title', res.message || '');
      row.show('result', Boolean(res));
    }));
  }
  const canRetry = r.status === 'failed' && !r.superseded_by && active;
  card.show('problem-row', false).show('raw', false).show('note-row', Boolean(r.note)).show('entries-row', Boolean(r.entries?.length))
    .show('failure', Boolean(r.failure)).show('superseded-row', Boolean(r.superseded_by))
    .show('retry', canNotify()).show('no-notifier', !canNotify()).show('retry-row', canRetry)
    .show('by', Boolean(r.proposal?.by)).show('summary-row', Boolean(r.proposal?.summary))
    .show('done', !live && ops.length > 0)
    .show('comment-row', Boolean(r.review?.note))
    .show('cancel', r.status === 'pending').show('abandon', activity === 'stalled') // before their row may go
    .show('cancel-row', (r.status === 'pending' || activity === 'stalled') && active)
    .show('spacer', closedStatus(r)).show('delete', closedStatus(r));
  if (live) loadProposal(r, card.slot('card'));
  else card.show('live', false);
  return card.root;
}

// loadProposal checks a proposal against the current data and draws it in its card (the
// element, already on the page), to apply the selected operations or reject it.
export async function loadProposal(r: Request, cardElement: HTMLElement): Promise<void> {
  const live = new Fragment(cardElement);
  let detail: RequestCheck;
  try {
    detail = await api<RequestCheck>('GET', `/api/requests/${r.id}`);
  } catch (err) {
    live.show('checking', false).add('live', 'error', (e) => e.text('message', message(err)));
    return;
  }
  const checks = new Map<number, Check>((detail.checks || []).map((c) => [c.index, c]));
  const ops = detail.request.proposal?.operations || [];
  const statusOf = (i: number) => (checks.get(i) || { status: 'ok' }).status;
  const usable = ops.map((_, i) => statusOf(i) === 'ok');
  // operations that use ${ref} depend on the one that defines it: they are disabled while it
  // is not selected (they would be skipped anyway)
  const deps = dependencies(ops);
  const autoOff = new Set<number>();
  const boxes: HTMLInputElement[] = [];
  const depNotes: HTMLElement[] = [];
  // the footer's controls, drawn after the operations
  let note: HTMLTextAreaElement | undefined;
  let applyBtn: HTMLButtonElement | undefined;

  const refresh = () => {
    const checked = boxes.map((b) => b.checked);
    const blockedBy = resolveSelection(usable, deps, checked, autoOff);
    boxes.forEach((b, i) => {
      if (!usable[i]) return;
      const blocker = blockedBy[i];
      b.checked = Boolean(checked[i]);
      b.disabled = blocker !== undefined;
      const depNote = depNotes[i];
      if (depNote) depNote.textContent = blocker !== undefined ? `Depends on operation ${blocker + 1}, which is not selected.` : '';
    });
    const n = boxes.filter((b) => b.checked).length;
    if (!applyBtn) return;
    applyBtn.textContent = `Apply selected (${n})`;
    applyBtn.disabled = n === 0;
  };

  // tickAll ticks or unticks every operation that can be chosen, as if clicked (so the choice
  // is kept as a draft)
  function tickAll(on: boolean): void {
    for (const b of boxes) {
      if (b.disabled || b.checked === on) continue;
      b.checked = on;
      b.dispatchEvent(new Event('change'));
    }
    refresh();
  }

  async function apply(): Promise<void> {
    if (!applyBtn || !note) return;
    const selected = boxes.map((b, i) => (b.checked ? i : -1)).filter((i) => i >= 0);
    const skipped = ops.length - selected.length;
    if (!confirm(`${plural(selected.length, 'operation', 'operations')} will be applied${skipped ? ` and ${skipped} discarded` : ''}. The proposal will be closed. Continue?`)) return;
    applyBtn.disabled = true;
    try {
      const res = await postJSON<AppliedResponse>(`/api/requests/${r.id}/apply`, { operations: selected, note: note.value });
      const results = res.request.review?.results || [];
      const ok = results.filter((x) => x.status === 'applied').length;
      const failed = results.filter((x) => !['applied', 'not_selected'].includes(x.status)).length;
      toast(`${r.id}: ${ok} applied${failed ? `, ${failed} with problems` : ''}`, failed ? 'err' : '');
      forget(r.id);
      await Promise.all([loadAll(), loadRequests()]);
      loadReport();
      state.stale = true;
      route();
    } catch (err) {
      applyBtn.disabled = false;
      toast('Applying failed: ' + message(err), 'err');
    }
  }

  live.show('checking', false)
    .add('live', 'bar', (bar) => bar.text('count', `${plural(ops.length, 'operation', 'operations')} proposed`)
      .on('all', 'click', () => tickAll(true))
      .on('none', 'click', () => tickAll(false)));
  const refs = refNames(ops); // the rows this proposal creates, by name
  ops.forEach((op, i) => live.add('live', 'op', (row) => {
    const c: Check = checks.get(i) || { index: i, status: 'ok' };
    const box = row.slot<HTMLInputElement>('check');
    boxes[i] = box;
    depNotes[i] = row.slot('depends');
    row.prop('check', 'checked', usable[i]).prop('check', 'disabled', !usable[i])
      .attr('check', 'aria-label', 'Apply operation ' + (i + 1))
      .on('check', 'change', refresh)
      .toggle('row', 'bad', !usable[i])
      .text('number', `${i + 1}`)
      .replace('operation', operation(op, refs))
      .text('check-error', `${OP_STATUS[c.status] ?? c.status}: ${c.message}`).show('check-error', !usable[i]);
    if (usable[i]) keep(box, `${r.id}/op/${i}`);
  }));
  live.add('live', 'footer', (footer) => {
    const reviewNote = footer.slot<HTMLTextAreaElement>('review-note');
    note = reviewNote;
    applyBtn = footer.slot<HTMLButtonElement>('apply');
    keep(reviewNote, `${r.id}/note`);
    footer.on('apply', 'click', apply).on('reject', 'click', () => reject(r, reviewNote.value));
  });
  refresh();
}

export async function deleteRequests(ids: string[]): Promise<void> {
  let done = 0;
  for (const id of ids) {
    const res = await fetch(`/api/requests/${id}`, { method: 'DELETE', headers: { 'X-Media-Shelf': '1' } });
    if (res.ok) done++;
    else toast(`${id}: ${((await res.json().catch(() => ({}))) as Partial<ErrorResponse>).error || res.statusText}`, 'err');
  }
  if (done) toast(done === 1 ? `${ids[0]} deleted` : `${done} requests deleted`);
  await loadRequests();
  state.stale = true;
  route();
}

// abandon marks failed a request nobody is working on any more (stalled), so it can be retried
// or deleted; the server refuses it while the reviewer may still answer.
async function abandon(r: Request): Promise<void> {
  if (!confirm(`Mark ${r.id} as failed? You will be able to retry or delete it. If the reviewer were still running, its answer would be dropped.`)) return;
  try {
    await postJSON(`/api/requests/${r.id}/abandon`, {});
    toast(`${r.id} marked as failed`);
    await loadRequests();
    state.stale = true;
    route();
  } catch (err) {
    toast('It could not be marked as failed: ' + message(err), 'err');
  }
}

export async function reject(r: Request, note: string): Promise<void> {
  if (!confirm(`Reject ${r.id}? No data will be changed.`)) return;
  try {
    await postJSON(`/api/requests/${r.id}/reject`, { note });
    toast(`${r.id} rejected`);
    forget(r.id);
    await loadRequests();
    state.stale = true;
    route();
  } catch (err) {
    toast('Rejecting failed: ' + message(err), 'err');
  }
}

// showFile shows a request's file as it is, numbered, with the line where reading it failed
// marked and in view (ADR-0042).
async function showFile(r: Request, box: HTMLElement): Promise<void> {
  box.replaceChildren(el('div', { class: 'sub' }, 'Loading…'));
  try {
    const { text } = await api<{ text: string }>('GET', `/api/requests/${encodeURIComponent(r.id)}/file`);
    const lines = fileLines(text, r.problem_line);
    box.replaceChildren(el('pre', {}, ...lines.map((l) => el('span', { class: l.bad ? 'line bad' : 'line' }, el('span', { class: 'n' }, String(l.n)), l.text + '\n'))));
    box.querySelector('.bad')?.scrollIntoView({ block: 'center' });
  } catch (err) {
    box.replaceChildren(el('div', { class: 'notice err' }, `The file could not be read: ${err instanceof Error ? err.message : String(err)}`));
  }
}
