import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { enterViewer, leaveViewer, onViewerStep, viewerPopState, type HistoryLike } from '../src/core/viewer-history.js';

// FakeHistory keeps a list of entries like the browser's; back() moves at once and reports
// whether the page would get a popstate (the test calls viewerPopState for it).
class FakeHistory implements HistoryLike {
  entries: unknown[];
  at: number;
  backs = 0;
  constructor(state: unknown = null) {
    this.entries = [state];
    this.at = 0;
  }
  get state(): unknown { return this.entries[this.at]; }
  pushState(data: unknown): void {
    this.entries = [...this.entries.slice(0, this.at + 1), data];
    this.at++;
  }
  replaceState(data: unknown): void { this.entries[this.at] = data; }
  back(): void {
    this.backs++;
    this.at--;
  }
  forward(): void { this.at++; }
}

// now runs leaveViewer's later work at once
const now = (f: () => void) => f();

describe('the photo viewer in the history', () => {
  it('adds a step that keeps what the entry held (the drawer)', () => {
    const h = new FakeHistory({ drawer: true });
    enterViewer(() => {}, h);
    assert.deepEqual(h.entries, [{ drawer: true }, { drawer: true, viewer: true }]);
    assert.ok(onViewerStep(h));
    leaveViewer(h, now);
    assert.ok(viewerPopState(h), 'its own Back is not routed');
  });

  it('closes on Back and the page stays', () => {
    const h = new FakeHistory();
    let closed = 0;
    enterViewer(() => closed++, h);
    h.back();
    assert.equal(viewerPopState(h), true);
    assert.equal(closed, 1);
    assert.equal(h.at, 0);
    h.back();
    assert.equal(viewerPopState(h), false, 'a second Back is the page’s');
  });

  it('takes its step away when closed with Esc or ✕, without routing', () => {
    const h = new FakeHistory();
    enterViewer(() => assert.fail('Esc closes the viewer itself, not through the history'), h);
    leaveViewer(h, now);
    assert.equal(h.backs, 1);
    assert.equal(h.at, 0);
    assert.equal(viewerPopState(h), true, 'the Back it asked for');
    h.back();
    assert.equal(viewerPopState(h), false, 'the next one is the user’s again');
  });

  it('leaves the step to a link followed from it', () => {
    const h = new FakeHistory();
    enterViewer(() => {}, h);
    let later: () => void = () => {};
    leaveViewer(h, (f) => { later = f; });
    h.replaceState({ page: '/queue?q=REV-0001' }); // navigate replaces the viewer's step
    later();
    assert.equal(h.backs, 0);
    assert.deepEqual(h.entries, [null, { page: '/queue?q=REV-0001' }]);
  });

  it('keeps the step when another viewer opened before it went', () => {
    const h = new FakeHistory();
    enterViewer(() => {}, h);
    let later: () => void = () => {};
    leaveViewer(h, (f) => { later = f; });
    enterViewer(() => {}, h);
    later();
    assert.equal(h.backs, 0);
    h.back();
    assert.ok(viewerPopState(h), 'Back closes the second one');
  });

  it('shows nothing again going Forward onto a closed viewer’s step', () => {
    const h = new FakeHistory({ drawer: true });
    enterViewer(() => {}, h);
    h.back();
    viewerPopState(h);
    h.forward();
    assert.equal(viewerPopState(h), true, 'the page is not drawn again');
    assert.deepEqual(h.state, { drawer: true }, 'the mark goes');
    assert.ok(!onViewerStep(h));
  });
});
