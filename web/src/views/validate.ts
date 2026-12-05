// Validación (/validate): configuration in use and the full validation report. The markup is
// in validate.html (ADR-0012).

import { loadReport } from '../components/status.js';
import { api } from '../core/api.js';
import type { Info, Issue } from '../core/api-types.js';
import { $ } from '../core/dom.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { route } from '../core/urls.js';

const issueText = (i: Issue): string => `${i.file}:${i.line} ${i.message}`;

export async function renderValidate(): Promise<void> {
  const page = render('views/validate').mount($('#view'));
  const [r, info] = await Promise.all([loadReport(), api<Info>('GET', '/api/info')]);
  page.text('data_dir', info.data_dir)
    .text('schema_file', info.schema_file)
    .text('photos_dir', info.photos_dir || '(sin configurar: la cola no muestra fotos)')
    .text('images_dir', info.images_dir || '(sin configurar: las fichas no muestran imágenes)')
    .text('config_file', info.config_file || '(solo parámetros)')
    .text('version', info.version)
    .text('schema_versions', `${r.schema_version} / ${r.data_schema_version || '—'}`)
    .text('totals', `Esquema ${r.schema_version} · ${r.rows} filas · ${r.reviewed} revisadas`)
    .on('again', 'click', () => { state.stale = true; route(); })
    .text('errors-title', `Errores (${r.errors.length})`)
    .text('warnings-title', `Avisos (${r.warnings.length})`);
  for (const i of r.errors) page.add('errors', 'issue', (row) => row.text('text', issueText(i)));
  for (const i of r.warnings) page.add('warnings', 'issue', (row) => row.text('text', issueText(i)));
  page.show('errors', r.errors.length > 0).show('no-errors', r.errors.length === 0)
    .show('warnings', r.warnings.length > 0).show('no-warnings', r.warnings.length === 0)
    .show('checking', false)
    .prop('config', 'hidden', false).prop('summary', 'hidden', false).prop('issues', 'hidden', false);
}
