import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { Report, SyncStatus } from '../src/core/api-types.js';
import { failedMessage, publishedMessage, syncChip, syncView } from '../src/core/sync.js';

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
  assert.equal(v?.publish?.label, 'Publish (3)');
  assert.equal(v?.publish?.disabled, false);
  assert.equal(v?.publish?.title, 'Publishes 3 local changes to the remote copy');
  assert.equal(syncView(status({ changes: 1 }), ok)?.publish?.title, 'Publishes 1 local change to the remote copy');
});

test('validation errors block publishing', () => {
  const v = syncView(status({ changes: 2 }), report(1));
  assert.equal(v?.publish?.disabled, true);
  assert.match(v?.publish?.title ?? '', /validation errors/);
});

test('remote changes give the notice and, without local changes, the download button', () => {
  const v = syncView(status({ incoming: 2 }), ok);
  assert.equal(v?.incoming?.label, '2 remote changes');
  assert.deepEqual(v?.pull, { label: 'Download', disabled: false });
  assert.equal(v?.publish, null);
  assert.equal(syncView(status({ incoming: 1 }), ok)?.incoming?.label, '1 remote change');
});

test('with changes on both sides only publishing is offered', () => {
  const v = syncView(status({ changes: 1, incoming: 2 }), ok);
  assert.equal(v?.pull, null);
  assert.match(v?.incoming?.title ?? '', /Publish yours/);
  assert.match(v?.publish?.title ?? '', /brings the remote changes too/);
});

test('while an action runs the buttons say so and are disabled', () => {
  let v = syncView(status({ changes: 2 }), ok, 'publish');
  assert.deepEqual(v?.publish, { label: 'Publishing…', disabled: true, title: 'Publishes 2 local changes to the remote copy' });
  v = syncView(status({ incoming: 1 }), ok, 'pull');
  assert.deepEqual(v?.pull, { label: 'Downloading…', disabled: true });
  v = syncView(status({ changes: 1, busy: true }), ok);
  assert.equal(v?.publish?.disabled, true, 'another tab or request is syncing');
});

test('the last failure is passed on', () => {
  assert.equal(syncView(status({ error: 'incoming: git fetch failed' }), ok)?.problem, 'incoming: git fetch failed');
});

test('published message', () => {
  assert.equal(publishedMessage(1), 'Published 1 change');
  assert.equal(publishedMessage(4), 'Published 4 changes');
});

test('a folder broken by a failed action still shows the failure', () => {
  assert.deepEqual(syncView(status({ ready: false, error: 'publish: git pull failed' }), ok),
    { publish: null, incoming: null, pull: null, problem: 'publish: git pull failed' });
});

test('failure messages say whether the attempt was undone', () => {
  assert.match(failedMessage('publish', true), /^Publishing failed; the attempt was undone/);
  assert.match(failedMessage('pull', false), /^Downloading the changes failed\. Check the data folder/);
});

test('the mark in the bar says what waits, in short and in full', () => {
  const chip = (s: Partial<SyncStatus>, running: '' | 'publish' | 'pull' = '') => syncChip(syncView(status(s), ok, running), status(s), running);
  assert.equal(chip({}), null, 'nothing waits: no mark');
  assert.deepEqual(chip({ changes: 3 }), { label: '↑ 3', title: '3 local changes to publish' });
  assert.deepEqual(chip({ incoming: 2 }), { label: '↓ 2', title: '2 remote changes to download' });
  assert.deepEqual(chip({ changes: 1, incoming: 2 }), { label: '↑ 1 · ↓ 2', title: '1 local change to publish\n2 remote changes to download' });
  assert.equal(chip({ changes: 3 }, 'publish')?.label, 'Publishing…');
  assert.deepEqual(chip({ ready: false, error: 'not a repository' }), { label: '⚠', title: 'The last sync attempt failed' });
});
