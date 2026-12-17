// Review (ADR-0035): the review queue, or the requests and their proposals, read only. Which
// one, and how it is narrowed and ordered, is the address:
//   /review?q=&status=&reason=&media=&order=   the queue; the filters are the computer's
//                                               (parseQueue: open entries by default)
//   /proposals?show=&kind=&order=               the requests: all, ready, waiting or history

import { MEDIA_SINGULAR, REASON_LABELS, REQ_KIND } from '../core/labels.js';
import { mediaKeys, queueFile, schema } from '../core/model.js';
import { statusTone } from '../core/proposals.js';
import { photoExists, photoThumbURL } from '../core/photos.js';
import { entryPhotos, filterEntries, parseQueue, queueQuery, type QueueView } from '../core/queue.js';
import { state } from '../core/state.js';
import { type Fragment, render } from '../core/template.js';
import {
  entrySub, entryTitle, QUEUE_ORDERS, queueOrdered, readyCount, REQUEST_ORDERS, REQUEST_SHOWS, type RequestFilter,
  requestStatus, requestSub, requestTitle, requestsShown,
} from './review-show.js';

export function renderReview(view: HTMLElement, show: 'queue' | 'proposals'): void {
  const page = render('phone/review').mount(view);
  const open = queueFile().items.filter((e) => e.status === 'open').length;
  page.text('queue-count', String(open)).text('proposals-count', String(readyCount(state.requests?.list || [])))
    .toggle('queue-tab', 'on', show === 'queue').toggle('proposals-tab', 'on', show === 'proposals')
    .prop('queue-part', 'hidden', show !== 'queue').prop('proposals-part', 'hidden', show !== 'proposals');
  if (show === 'queue') drawQueue(page);
  else drawRequests(page);
}

// fill puts options in a select of the page and chooses one.
function fill(page: Fragment, select: string, pairs: [value: string, text: string][], chosen: string): HTMLSelectElement {
  for (const [value, text] of pairs) page.add(select, 'option', (o) => o.text('name', text).prop('name', 'value', value));
  const el = page.slot<HTMLSelectElement>(select);
  el.value = chosen;
  return el;
}

function drawQueue(page: Fragment): void {
  const params = new URLSearchParams(location.search);
  const view: QueueView = parseQueue(params);
  let order = QUEUE_ORDERS.some((o) => o.key === params.get('order')) ? params.get('order')! : QUEUE_ORDERS[0]!.key;
  const remember = () => {
    const q = new URLSearchParams(queueQuery(view));
    if (order !== QUEUE_ORDERS[0]!.key) q.set('order', order);
    const s = q.toString();
    history.replaceState(history.state, '', `/review${s ? `?${s}` : ''}`);
  };
  const entries = queueFile().items;
  const drawStatuses = () => {
    page.clear('statuses');
    const statuses: [string, string][] = [['open', 'Open'], ['resolved', 'Resolved'], ['discarded', 'Discarded'], ['', 'All']];
    for (const [value, name] of statuses) {
      const count = value ? entries.filter((e) => e.status === value).length : entries.length;
      page.add('statuses', 'status', (c) => c.text('label', `${name} ${count}`).toggle('label', 'on', view.status === value)
        .on('label', 'click', () => { view.status = value; remember(); drawStatuses(); drawRows(); }));
    }
  };
  const drawRows = () => {
    page.clear('entries');
    const rows = queueOrdered(filterEntries(entries, view), order);
    const narrowed = Boolean(view.q || view.reason || view.media);
    page.text('entries-hint', !rows.length ? (narrowed || view.status !== 'open' ? 'Nothing found.' : 'No open entries.')
      : narrowed ? `${rows.length} found.` : '');
    for (const e of rows) {
      const photos = entryPhotos(e).filter(photoExists); // a photo listed may be gone from the folders
      page.add('entries', 'entry', (r) => {
        r.href('link', `/review/${encodeURIComponent(e.id)}`).text('title', entryTitle(e)).text('sub', entrySub(e, photos.length))
          .toggle('link', 'closed', e.status !== 'open');
        // without a photo, the box shows what the entry is about (phone.css)
        if (photos[0]) r.attr('cover', 'src', photoThumbURL(photos[0]));
        else r.attr('cover-box', 'data-media', e.media_type || '');
      });
    }
  };
  const input = page.slot<HTMLInputElement>('query');
  input.value = view.q;
  input.addEventListener('input', () => { view.q = input.value; remember(); drawRows(); });
  const reasons = Object.keys(schema().review_queue.reasons);
  const reason = fill(page, 'reason', reasons.map((r) => [r, REASON_LABELS[r] || r]), view.reason);
  reason.addEventListener('change', () => { view.reason = reason.value; remember(); drawRows(); });
  const media = fill(page, 'media', mediaKeys().map((m) => [m, MEDIA_SINGULAR[m] || m]), view.media);
  media.addEventListener('change', () => { view.media = media.value; remember(); drawRows(); });
  const sort = fill(page, 'order', QUEUE_ORDERS.map((o) => [o.key, o.name]), order);
  sort.addEventListener('change', () => { order = sort.value; remember(); drawRows(); });
  remember();
  drawStatuses();
  drawRows();
}

function drawRequests(page: Fragment): void {
  const params = new URLSearchParams(location.search);
  const requests = state.requests?.list || [];
  const f: RequestFilter = {
    show: REQUEST_SHOWS.some((s) => s.key === params.get('show')) ? params.get('show')! : REQUEST_SHOWS[0]!.key,
    kind: REQ_KIND[params.get('kind') || ''] ? params.get('kind')! : '',
    order: REQUEST_ORDERS.some((o) => o.key === params.get('order')) ? params.get('order')! : REQUEST_ORDERS[0]!.key,
  };
  const remember = () => {
    const q = new URLSearchParams();
    if (f.show !== REQUEST_SHOWS[0]!.key) q.set('show', f.show);
    if (f.kind) q.set('kind', f.kind);
    if (f.order !== REQUEST_ORDERS[0]!.key) q.set('order', f.order);
    const s = q.toString();
    history.replaceState(history.state, '', `/proposals${s ? `?${s}` : ''}`);
  };
  const drawShows = () => {
    page.clear('shows');
    for (const s of REQUEST_SHOWS) {
      const count = requestsShown(requests, { ...f, show: s.key }).reduce((n, g) => n + g.list.length, 0);
      page.add('shows', 'show', (c) => c.text('label', `${s.name} ${count}`).toggle('label', 'on', f.show === s.key)
        .on('label', 'click', () => { f.show = s.key; remember(); drawShows(); drawList(); }));
    }
  };
  const drawList = () => {
    page.clear('groups');
    const configured = state.requests?.configured !== false;
    const groups = requestsShown(requests, f).filter((g) => g.list.length);
    page.text('requests-hint', !configured ? 'Requests need a photo folder, configured on the computer.'
      : !requests.length ? 'No requests yet.' : !groups.length ? 'Nothing found.' : '');
    for (const { title, list } of groups) {
      page.add('groups', 'group', (g) => {
        g.text('title', `${title} (${list.length})`);
        for (const r of list) {
          g.add('requests', 'request', (row) => {
            const tone = r.problem ? 'err' : statusTone(r.status);
            row.href('link', `/proposal/${encodeURIComponent(r.id)}`).text('title', requestTitle(r)).text('sub', requestSub(r))
              .text('status', requestStatus(r)).toggle('status', tone || 'plain', true);
          });
        }
      });
    }
  };
  const kind = fill(page, 'kind', Object.entries(REQ_KIND), f.kind);
  kind.addEventListener('change', () => { f.kind = kind.value; remember(); drawShows(); drawList(); });
  const sort = fill(page, 'request-order', REQUEST_ORDERS.map((o) => [o.key, o.name]), f.order);
  sort.addEventListener('change', () => { f.order = sort.value; remember(); drawList(); });
  remember();
  drawShows();
  drawList();
}
