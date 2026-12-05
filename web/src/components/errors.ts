// Common handling of failed writes: conflicts (file changed on disk), data not migrated,
// validation issues.

import { loadReport } from './status.js';
import { ApiError } from '../core/api.js';
import type { Issue } from '../core/api-types.js';
import { toast } from '../core/dom.js';
import { state } from '../core/state.js';
import { route } from '../core/urls.js';

// errors from writes: conflict -> reload, validation -> return issues (null: handled here)
export async function handleWriteError(err: unknown, reload: () => Promise<unknown>): Promise<Issue[] | null> {
  if (err instanceof ApiError && err.status === 409 && err.body?.error === 'syncing') {
    toast('Se están publicando los datos; no se guarda nada. Repite el cambio en un momento.', 'err');
    return null;
  }
  if (err instanceof ApiError && err.status === 409) {
    toast('El fichero ha cambiado en disco (¿otra herramienta o Claude?). Recargo los datos; repite el cambio.', 'err');
    await reload();
    state.drawerGuard = null;
    state.stale = true;
    route();
    return null;
  }
  if (err instanceof ApiError && err.status === 412) {
    toast('Los datos no están migrados a la versión actual del esquema; no se guarda nada. ' + err.message, 'err');
    loadReport();
    return null;
  }
  if (err instanceof ApiError && err.status === 422) return err.body.issues || [];
  toast('Error: ' + (err instanceof Error ? err.message : String(err)), 'err');
  return null;
}
