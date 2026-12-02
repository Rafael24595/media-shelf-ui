// The data sync in the top bar (ADR-0014); what it shows is worked out in core/sync.js, the
// markup is sync-bar.html. Nothing is drawn without a sync configured, or when its folder
// cannot be synced.
//
// The local count is read again after every write; the remote is looked at on start, on
// coming back to the tab and every CHECK_MS.

import { loadAll, onWrite } from '../core/api.js';
import { $, toast } from '../core/dom.js';
import { state } from '../core/state.js';
import { CHECK_MS, failedMessage, publishedMessage, syncView } from '../core/sync.js';
import { render } from '../core/template.js';
import { route } from '../core/urls.js';
import { loadReport, onReport } from './status.js';

const H = { 'X-Media-Shelf': '1' };
let status = null;
let running = '';
let timer = null;

// call answers the body of errors too (busy, the output of a failed command), which api()
// and postJSON do not keep; sync calls are not writes, so they do not notify onWrite
async function call(method, url) {
  const res = await fetch(url, { method, headers: method === 'GET' ? {} : H });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, body };
}

// refresh reads the local side (quick); check also looks at the remote (network)
async function refresh() {
  const { ok, body } = await call('GET', '/api/sync');
  if (ok) { status = body; draw(); }
}

async function check() {
  if (!status?.configured || !status.ready) return;
  const { ok, body } = await call('POST', '/api/sync/check');
  if (ok) status = body;
  else if (body.error !== 'busy') status = { ...status, error: body.message || body.error };
  draw();
}

async function run(action) {
  const before = status.changes;
  running = action;
  draw();
  const { ok, body } = await call('POST', `/api/sync/${action}`);
  running = '';
  if (ok) {
    status = body;
    if (action === 'publish') toast(publishedMessage(before));
    else {
      // the files changed under the page: everything is read again
      await loadAll();
      state.stale = true;
      route();
      toast('Cambios remotos descargados');
    }
    loadReport();
  } else {
    toast(body.error === 'sync failed' ? failedMessage(action, body.undone) : 'No se pudo sincronizar: ' + (body.message || body.error), 'err');
    await refresh();
  }
  draw();
}

function draw() {
  const host = $('#sync');
  const v = syncView(status, state.report, running);
  if (!v || !(v.problem || v.incoming || v.pull || v.publish)) { host.replaceChildren(); return; }
  const f = render('components/sync-bar');
  if (v.problem) f.attr('problem', 'title', 'Último intento de sincronizar: ' + v.problem);
  if (v.incoming) f.text('incoming', v.incoming.label).attr('incoming', 'title', v.incoming.title);
  if (v.pull) f.text('pull', v.pull.label).prop('pull', 'disabled', v.pull.disabled).on('pull', 'click', () => run('pull'));
  if (v.publish) {
    f.text('publish', v.publish.label).prop('publish', 'disabled', v.publish.disabled).attr('publish', 'title', v.publish.title)
      .on('publish', 'click', () => run('publish'));
  }
  f.show('problem', Boolean(v.problem)).show('incoming', Boolean(v.incoming)).show('pull', Boolean(v.pull)).show('publish', Boolean(v.publish));
  host.replaceChildren(f.slot('bar'));
}

// startSync draws the bar and keeps it up to date.
export async function startSync() {
  await refresh();
  if (!status?.configured) return; // nothing to keep up to date
  check();
  timer = setInterval(check, CHECK_MS);
  let pending = null;
  // writes come in bursts (marking several rows): count once after the last
  onWrite(() => { clearTimeout(pending); pending = setTimeout(refresh, 500); });
  onReport(draw);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
}
