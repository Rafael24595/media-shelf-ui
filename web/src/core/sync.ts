// What the top bar shows of the data sync (ADR-0014), worked out from the server's status,
// the validation report and the action running. Pure: the component draws it.

import type { Report, SyncStatus } from './api-types.js';
import { plural } from './labels.js';

// the remote is looked at every 10 minutes, at start and on coming back to the tab
export const CHECK_MS = 10 * 60 * 1000;

// Action is a sync action under way: publishing, pulling, or none ('').
export type Action = '' | 'publish' | 'pull';

// SyncView is what the top bar shows of the sync (syncView).
export interface SyncView {
  publish: { label: string; disabled: boolean; title: string } | null;
  incoming: { label: string; title: string } | null;
  pull: { label: string; disabled: boolean } | null;
  problem: string;
}

// syncView returns null when nothing is shown: no sync configured, or a folder that cannot
// be synced (not a repository, no remote…). A folder that stops being syncable after an
// action failed shows the failure only: hiding it would hide that something went wrong.
// Otherwise:
//   publish: {label, disabled, title} or null when there is nothing to publish
//   incoming: {label, title} or null when there is nothing to download
//   pull: {label, disabled} or null; only offered without local changes, since publishing
//         also brings the remote ones
//   problem: the last failure, or ''
// running is the action under way: 'publish', 'pull' or ''.
export function syncView(status: SyncStatus | null | undefined, report: Report | null | undefined, running: Action = ''): SyncView | null {
  if (!status || !status.configured) return null;
  if (!status.ready) return status.error ? { publish: null, incoming: null, pull: null, problem: status.error } : null;
  const changes = status.changes || 0;
  const incoming = status.incoming || 0;
  const errors = report ? report.errors.length : 0;
  const busy = Boolean(running) || status.busy;

  let publish: SyncView['publish'] = null;
  if (changes > 0 || running === 'publish') {
    let title = `Publishes ${plural(changes, 'local change', 'local changes')} to the remote copy`;
    if (errors > 0) title = 'Fix the validation errors before publishing';
    else if (incoming > 0) title += ' (and brings the remote changes too)';
    publish = {
      label: running === 'publish' ? 'Publishing…' : `Publish (${changes})`,
      disabled: busy || errors > 0,
      title,
    };
  }

  let pull: SyncView['pull'] = null;
  let notice: SyncView['incoming'] = null;
  if (incoming > 0 || running === 'pull') {
    notice = {
      label: plural(incoming, 'remote change', 'remote changes'),
      title: changes > 0
        ? 'The remote copy has changes. Publish yours: publishing brings them too.'
        : 'The remote copy has changes that are not here yet.',
    };
    if (changes === 0) pull = { label: running === 'pull' ? 'Downloading…' : 'Download', disabled: busy };
  }

  return { publish, incoming: notice, pull, problem: status.error || '' };
}

// SyncChip is the sync's mark in the bar: what waits, in short, and in full for its tooltip.
export interface SyncChip {
  label: string;
  title: string;
}

// syncChip is the mark for a view: ↑ the local changes to publish, ↓ the remote ones to
// download, ⚠ after a failed attempt; what is running while it runs. Null when the view
// shows nothing.
export function syncChip(v: SyncView | null, status: SyncStatus | null | undefined, running: Action = ''): SyncChip | null {
  if (!v || !(v.problem || v.incoming || v.pull || v.publish)) return null;
  const changes = status?.changes || 0, incoming = status?.incoming || 0;
  const parts: string[] = [], lines: string[] = [];
  if (v.problem) { parts.push('⚠'); lines.push('The last sync attempt failed'); }
  if (running) parts.push(running === 'publish' ? 'Publishing…' : 'Downloading…');
  else {
    if (changes) { parts.push(`↑ ${changes}`); lines.push(`${plural(changes, 'local change', 'local changes')} to publish`); }
    if (incoming) { parts.push(`↓ ${incoming}`); lines.push(`${plural(incoming, 'remote change', 'remote changes')} to download`); }
  }
  return { label: parts.join(' · '), title: lines.join('\n') };
}

// failedMessage is the toast after an action failed; undone: the folder was left as it was
// before trying (the configured recover action ran).
export function failedMessage(action: Action, undone: boolean): string {
  const what = action === 'publish' ? 'Publishing failed' : 'Downloading the changes failed';
  if (!undone) return `${what}. Check the data folder: the details are under ⚠.`;
  return `${what}; the attempt was undone and the data is as it was. If both sides changed the same rows, it has to be solved outside the application. The details are under ⚠.`;
}

// publishedMessage is the toast after publishing.
export function publishedMessage(before: number): string {
  return `Published ${plural(before, 'change', 'changes')}`;
}
