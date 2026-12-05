import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { Report, SyncStatus } from '../src/core/api-types.js';
import { failedMessage, publishedMessage, syncView } from '../src/core/sync.js';

const report = (errors: number): Report => ({
  schema_version: 'test', files: [], rows: 0, reviewed: 0, warnings: [],
  errors: Array.from({ length: errors }, () => ({ severity: 'error', file: 'movies.csv', line: 2, message: 'x' })),
});
const ok = report(0);
const status = (s: Partial<SyncStatus>): SyncStatus => ({ configured: true, ready: true, changes: 0, incoming: 0, checked_at: null, busy: false, ...s });

test('nothing is shown without a sync or with a folder that cannot be synced', () => {
  assert.equal(syncView(null, ok), null);
  assert.equal(syncView(status({ configured: false }), ok), null);
  assert.equal(syncView(status({ ready: false, changes: 3 }), ok), null);
});

test('in step with the remote, the bar is empty', () => {
  assert.deepEqual(syncView(status({}), ok), { publish: null, incoming: null, pull: null, problem: '' });
});

test('local changes give the publish button with their count', () => {
  const v = syncView(status({ changes: 3 }), ok);
  assert.equal(v?.publish?.label, 'Publicar (3)');
  assert.equal(v?.publish?.disabled, false);
  assert.equal(v?.publish?.title, 'Publica 3 cambios locales en la copia remota');
  assert.equal(syncView(status({ changes: 1 }), ok)?.publish?.title, 'Publica 1 cambio local en la copia remota');
});

test('validation errors block publishing', () => {
  const v = syncView(status({ changes: 2 }), report(1));
  assert.equal(v?.publish?.disabled, true);
  assert.match(v?.publish?.title ?? '', /errores de validación/);
});

test('remote changes give the notice and, without local changes, the download button', () => {
  const v = syncView(status({ incoming: 2 }), ok);
  assert.equal(v?.incoming?.label, '2 cambios remotos');
  assert.deepEqual(v?.pull, { label: 'Descargar', disabled: false });
  assert.equal(v?.publish, null);
  assert.equal(syncView(status({ incoming: 1 }), ok)?.incoming?.label, '1 cambio remoto');
});

test('with changes on both sides only publishing is offered', () => {
  const v = syncView(status({ changes: 1, incoming: 2 }), ok);
  assert.equal(v?.pull, null);
  assert.match(v?.incoming?.title ?? '', /Publica los tuyos/);
  assert.match(v?.publish?.title ?? '', /también trae los cambios remotos/);
});

test('while an action runs the buttons say so and are disabled', () => {
  let v = syncView(status({ changes: 2 }), ok, 'publish');
  assert.deepEqual(v?.publish, { label: 'Publicando…', disabled: true, title: 'Publica 2 cambios locales en la copia remota' });
  v = syncView(status({ incoming: 1 }), ok, 'pull');
  assert.deepEqual(v?.pull, { label: 'Descargando…', disabled: true });
  v = syncView(status({ changes: 1, busy: true }), ok);
  assert.equal(v?.publish?.disabled, true, 'another tab or request is syncing');
});

test('the last failure is passed on', () => {
  assert.equal(syncView(status({ error: 'incoming: git fetch failed' }), ok)?.problem, 'incoming: git fetch failed');
});

test('published message', () => {
  assert.equal(publishedMessage(1), 'Publicado 1 cambio');
  assert.equal(publishedMessage(4), 'Publicados 4 cambios');
});

test('a folder broken by a failed action still shows the failure', () => {
  assert.deepEqual(syncView(status({ ready: false, error: 'publish: git pull failed' }), ok),
    { publish: null, incoming: null, pull: null, problem: 'publish: git pull failed' });
});

test('failure messages say whether the attempt was undone', () => {
  assert.match(failedMessage('publish', true), /^No se pudo publicar; se ha deshecho el intento/);
  assert.match(failedMessage('pull', false), /^No se pudieron descargar los cambios\. Revisa la carpeta/);
});
