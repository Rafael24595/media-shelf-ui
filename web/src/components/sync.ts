// The data sync in the top bar (ADR-0014): a mark with what waits and, under it, the details
// and the buttons; what it shows is worked out in core/sync.ts, the markup is sync-bar.html. Nothing is drawn without a sync configured, or when its folder
// cannot be synced.
//
// The local count is read again after every write; the remote is looked at on start, on
// coming back to the tab and every CHECK_MS.

import { loadAll, onWrite } from '../core/api.js';
import type { SyncError, SyncStatus } from '../core/api-types.js';
import { $, toast } from '../core/dom.js';
import { state } from '../core/state.js';
import { plural } from '../core/labels.js';
import { CHECK_MS, failedMessage, publishedMessage, syncChip, syncView, type Action } from '../core/sync.js';
import { type Fragment, render } from '../core/template.js';
import { type Popover, popover } from './popover.js';
import { route } from '../core/urls.js';
import { loadReport, onReport } from './status.js';

const H = { 'X-Media-Shelf': '1' };
let status: SyncStatus | null = null;
let running: Action = '';

// call answers the body of errors too (busy, the output of a failed command), which api()
// and postJSON do not keep; sync calls are not writes, so they do not notify onWrite
type Answer = { ok: true; body: SyncStatus } | { ok: false; body: Partial<SyncError> };

async function call(method: string, url: string): Promise<Answer> {
  const res = await fetch(url, { method, headers: method === 'GET' ? {} : H });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, body } as Answer;
}

// refresh reads the local side (quick); check also looks at the remote (network)
async function refresh(): Promise<void> {
  const answer = await call('GET', '/api/sync');
  if (answer.ok) { status = answer.body; draw(); }
}

async function check(): Promise<void> {
  if (!status?.configured || !status.ready) return;
  const answer = await call('POST', '/api/sync/check');
  if (answer.ok) status = answer.body;
  else if (answer.body.error !== 'busy') status = { ...status, error: answer.body.message || answer.body.error };
  draw();
}

async function run(action: 'publish' | 'pull'): Promise<void> {
  const before = status?.changes ?? 0;
  running = action;
  draw();
  const answer = await call('POST', `/api/sync/${action}`);
  running = '';
  if (answer.ok) {
    status = answer.body;
    if (action === 'publish') toast(publishedMessage(before));
    else {
      // the files changed under the page: everything is read again
      await loadAll();
      state.stale = true;
      route();
      toast('Remote changes downloaded');
    }
    loadReport();
  } else {
    const body = answer.body;
    toast(body.error === 'sync failed' ? failedMessage(action, Boolean(body.undone)) : 'Sync failed: ' + (body.message || body.error), 'err');
    await refresh();
  }
  draw();
}

// bar is the sync's markup, made once: drawing it again only changes what it says, so its
// details stay open while the counts change under them
let bar: Fragment | null = null;
let details: Popover | null = null;

function draw(): void {
  const host = $('#sync');
  const v = syncView(status, state.report, running);
  const chip = syncChip(v, status, running);
  if (!v || !chip) {
    details?.close();
    host.hidden = true;
    return;
  }
  if (!bar) {
    bar = render('components/sync-bar').mount(host);
    details = popover(bar.slot('chip'), host.querySelector<HTMLElement>('.sync-pop')!); // slots inside a slot are not its own
    bar.slot<HTMLButtonElement>('pull').onclick = () => run('pull');
    bar.slot<HTMLButtonElement>('publish').onclick = () => run('publish');
  }
  host.hidden = false;
  const changes = status?.changes || 0;
  bar.text('chip', chip.label).attr('chip', 'title', chip.title)
    .text('problem', v.problem ? '⚠ Last sync attempt: ' + v.problem : '')
    .text('changes', changes ? `${plural(changes, 'local change', 'local changes')} to publish.` : '')
    .text('incoming', v.incoming ? `${v.incoming.label}. ${v.incoming.title}` : '')
    // hidden, not left out (show): the bar is drawn again into the same markup
    .prop('problem', 'hidden', !v.problem).prop('changes', 'hidden', !changes).prop('incoming', 'hidden', !v.incoming)
    .prop('pull', 'hidden', !v.pull).prop('publish', 'hidden', !v.publish);
  if (v.pull) bar.text('pull', v.pull.label).prop('pull', 'disabled', v.pull.disabled);
  if (v.publish) bar.text('publish', v.publish.label).prop('publish', 'disabled', v.publish.disabled).attr('publish', 'title', v.publish.title);
}

// startSync draws the bar and keeps it up to date.
export async function startSync(): Promise<void> {
  await refresh();
  if (!status?.configured) return; // nothing to keep up to date
  check();
  setInterval(check, CHECK_MS);
  let pending: ReturnType<typeof setTimeout> | undefined;
  // writes come in bursts (marking several rows): count once after the last
  onWrite(() => { clearTimeout(pending); pending = setTimeout(refresh, 500); });
  onReport(draw);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
}
