// Review (ADR-0035): the review queue, or the requests and their proposals, read only. Which
// one is the address: /review (?all=1 with the closed entries) or /proposals.

import type { Item } from '../core/api-types.js';
import { queueFile } from '../core/model.js';
import { statusTone } from '../core/proposals.js';
import { photoExists, photoThumbURL } from '../core/photos.js';
import { entryPhotos } from '../core/queue.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { entrySub, entryTitle, queueShown, requestStatus, requestSub, requestTitle, requestsShown } from './review-show.js';

export function renderReview(view: HTMLElement, show: 'queue' | 'proposals'): void {
  const page = render('phone/review').mount(view);
  const entries = queueFile().items;
  const requests = requestsShown(state.requests?.list || []);
  const open = entries.filter((e) => e.status === 'open').length;
  page.text('queue-count', String(open)).text('proposals-count', String(requests.open.length))
    .toggle('queue-tab', 'on', show === 'queue').toggle('proposals-tab', 'on', show === 'proposals')
    .prop('queue-part', 'hidden', show !== 'queue').prop('proposals-part', 'hidden', show !== 'proposals');
  if (show === 'queue') drawQueue(page, entries);
  else drawRequests(page, requests);
}

function drawQueue(page: ReturnType<typeof render>, entries: Item[]): void {
  let all = new URLSearchParams(location.search).get('all') === '1';
  const box = page.slot<HTMLInputElement>('all');
  box.checked = all;
  const draw = () => {
    page.clear('entries');
    const rows = queueShown(entries, all);
    page.text('no-entries', rows.length ? '' : all ? 'The review queue is empty.' : 'No open entries.');
    for (const e of rows) {
      const photos = entryPhotos(e).filter(photoExists); // a photo listed may be gone from the folders
      page.add('entries', 'entry', (r) => {
        r.href('link', `/review/${encodeURIComponent(e.id)}`).text('title', entryTitle(e)).text('sub', entrySub(e, photos.length))
          .toggle('link', 'closed', e.status !== 'open');
        if (photos[0]) r.attr('cover', 'src', photoThumbURL(photos[0]));
      });
    }
  };
  box.addEventListener('change', () => {
    all = box.checked;
    history.replaceState(history.state, '', all ? '/review?all=1' : '/review');
    draw();
  });
  draw();
}

function drawRequests(page: ReturnType<typeof render>, requests: ReturnType<typeof requestsShown>): void {
  const configured = state.requests?.configured !== false;
  const none = !requests.open.length && !requests.closed.length;
  page.text('no-requests', !configured ? 'Requests need a photo folder, configured on the computer.' : none ? 'No requests yet.' : '');
  const groups: [string, typeof requests.open][] = [['Open', requests.open], ['History', requests.closed]];
  for (const [heading, list] of groups) {
    if (!list.length) continue;
    page.add('groups', 'group', (g) => {
      g.text('title', `${heading} (${list.length})`);
      for (const r of list) {
        g.add('requests', 'request', (row) => {
          const tone = r.problem ? 'err' : statusTone(r.status);
          row.href('link', `/proposal/${encodeURIComponent(r.id)}`).text('title', requestTitle(r)).text('sub', requestSub(r))
            .text('status', requestStatus(r)).toggle('status', tone || 'plain', true);
        });
      }
    });
  }
}
