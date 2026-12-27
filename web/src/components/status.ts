// The validation badge in the top bar and the report it shows.

import { api } from '../core/api.js';
import type { Report } from '../core/api-types.js';
import { $ } from '../core/dom.js';
import { plural } from '../core/labels.js';
import { state } from '../core/state.js';
import { navigate } from '../core/urls.js';

// listeners called whenever a new report is shown (the sync bar: errors block publishing)
const reportListeners: (() => void)[] = [];
export const onReport = (fn: () => void): void => { reportListeners.push(fn); };

export async function loadReport(): Promise<Report> {
  const report = await api<Report>('GET', '/api/validate');
  state.report = report;
  renderStatus();
  return report;
}

export function renderStatus(): void {
  const s = $('#status');
  const r = state.report;
  // nothing to say before the data has been checked: an empty badge reads as a broken control
  s.hidden = !r;
  if (!r) { s.textContent = ''; return; }
  const ok = r.errors.length === 0;
  s.className = 'status ' + (ok ? 'ok' : 'bad');
  // a mark in the bar; the whole of it in its tooltip
  const full = ok ? `Valid · ${plural(r.warnings.length, 'warning', 'warnings')}` : plural(r.errors.length, 'error', 'errors');
  s.textContent = ok ? (r.warnings.length ? `✓ ${r.warnings.length}` : '✓') : `✗ ${r.errors.length}`;
  s.title = `${full}: see the validation`;
  s.setAttribute('aria-label', full);
  s.onclick = () => navigate('/validate');
  for (const fn of reportListeners) fn();
}
