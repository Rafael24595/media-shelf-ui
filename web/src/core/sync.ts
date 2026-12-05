// What the top bar shows of the data sync (ADR-0014), worked out from the server's status,
// the validation report and the action running. Pure: the component draws it.

import type { Report, SyncStatus } from './api-types.js';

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

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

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
    let title = `Publica ${plural(changes, 'cambio local', 'cambios locales')} en la copia remota`;
    if (errors > 0) title = 'Corrige los errores de validación antes de publicar';
    else if (incoming > 0) title += ' (también trae los cambios remotos)';
    publish = {
      label: running === 'publish' ? 'Publicando…' : `Publicar (${changes})`,
      disabled: busy || errors > 0,
      title,
    };
  }

  let pull: SyncView['pull'] = null;
  let notice: SyncView['incoming'] = null;
  if (incoming > 0 || running === 'pull') {
    notice = {
      label: plural(incoming, 'cambio remoto', 'cambios remotos'),
      title: changes > 0
        ? 'Hay cambios en la copia remota. Publica los tuyos: al publicar se traen también.'
        : 'Hay cambios en la copia remota que todavía no están aquí.',
    };
    if (changes === 0) pull = { label: running === 'pull' ? 'Descargando…' : 'Descargar', disabled: busy };
  }

  return { publish, incoming: notice, pull, problem: status.error || '' };
}

// failedMessage is the toast after an action failed; undone: the folder was left as it was
// before trying (the configured recover action ran).
export function failedMessage(action: Action, undone: boolean): string {
  const what = action === 'publish' ? 'No se pudo publicar' : 'No se pudieron descargar los cambios';
  if (!undone) return `${what}. Revisa la carpeta de datos: el detalle está en ⚠.`;
  return `${what}; se ha deshecho el intento y los datos están como antes. Si los dos lados cambiaron las mismas filas, hay que resolverlo fuera de la aplicación. El detalle está en ⚠.`;
}

// publishedMessage is the toast after publishing.
export function publishedMessage(before: number): string {
  return before === 1 ? 'Publicado 1 cambio' : `Publicados ${before} cambios`;
}
