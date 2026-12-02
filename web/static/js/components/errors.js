// Common handling of failed writes: conflicts (file changed on disk), data not migrated,
// validation issues.

import { loadReport } from './status.js';
import { ApiError } from '../core/api.js';
import { toast } from '../core/dom.js';
import { state } from '../core/state.js';
import { route } from '../core/urls.js';

// errors from writes: conflict -> reload, validation -> return issues
export async function handleWriteError(err, reload) {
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
  toast('Error: ' + err.message, 'err');
  return null;
}
