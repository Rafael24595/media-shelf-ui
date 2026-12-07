// Validation (/validate): configuration in use and the full validation report. The markup is
// in validate.html (ADR-0012).

import { loadReport } from '../components/status.js';
import { api } from '../core/api.js';
import type { Info, Issue } from '../core/api-types.js';
import { $ } from '../core/dom.js';
import { plural } from '../core/labels.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { route } from '../core/urls.js';

const issueText = (i: Issue): string => `${i.file}:${i.line} ${i.message}`;

export async function renderValidate(): Promise<void> {
  const page = render('views/validate').mount($('#view'));
  const [r, info] = await Promise.all([loadReport(), api<Info>('GET', '/api/info')]);
  page.text('data_dir', info.data_dir)
    .text('schema_file', info.schema_file)
    .text('photos_dir', info.photos_dir || '(not configured: the queue shows no photos)')
    .text('images_dir', info.images_dir || '(not configured: items show no images)')
    .text('config_file', info.config_file || '(flags only)')
    .text('version', info.version)
    .text('schema_versions', `${r.schema_version} / ${r.data_schema_version || '—'}`)
    .text('totals', `Schema ${r.schema_version} · ${plural(r.rows, 'row', 'rows')} · ${r.reviewed} reviewed`)
    .on('again', 'click', () => { state.stale = true; route(); })
    .text('errors-title', `Errors (${r.errors.length})`)
    .text('warnings-title', `Warnings (${r.warnings.length})`);
  for (const i of r.errors) page.add('errors', 'issue', (row) => row.text('text', issueText(i)));
  for (const i of r.warnings) page.add('warnings', 'issue', (row) => row.text('text', issueText(i)));
  page.show('errors', r.errors.length > 0).show('no-errors', r.errors.length === 0)
    .show('warnings', r.warnings.length > 0).show('no-warnings', r.warnings.length === 0)
    .show('checking', false)
    .prop('config', 'hidden', false).prop('summary', 'hidden', false).prop('issues', 'hidden', false);
}
