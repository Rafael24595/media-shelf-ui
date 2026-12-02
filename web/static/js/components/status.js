// The validation badge in the top bar and the report it shows.

import { api } from '../core/api.js';
import { $ } from '../core/dom.js';
import { state } from '../core/state.js';
import { navigate } from '../core/urls.js';

// listeners called whenever a new report is shown (the sync bar: errors block publishing)
const reportListeners = [];
export const onReport = (fn) => reportListeners.push(fn);

export async function loadReport() {
  state.report = await api('GET', '/api/validate');
  renderStatus();
  return state.report;
}

export function renderStatus() {
  const s = $('#status');
  const r = state.report;
  if (!r) { s.textContent = ''; return; }
  const ok = r.errors.length === 0;
  s.className = 'status ' + (ok ? 'ok' : 'bad');
  s.textContent = ok ? `✓ Válido · ${r.warnings.length} avisos` : `✗ ${r.errors.length} errores`;
  s.onclick = () => navigate('/validate');
  for (const fn of reportListeners) fn();
}
