import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { keepLatest } from '../src/core/latest.js';

describe('keepLatest', () => {
  it('has nothing until a load ends, then keeps what it gave', async () => {
    let n = 0;
    const l = keepLatest(async () => ++n);
    assert.equal(l.last, undefined);
    assert.equal(await l.refresh(), 1);
    assert.equal(l.last, 1);
    assert.equal(await l.refresh(), 2, 'loads anew each time it is asked, once the last ended');
    assert.equal(l.last, 2);
  });
  it('shares the load running: asked again meanwhile, it does not load twice', async () => {
    let loads = 0;
    let finish: (v: string) => void = () => {};
    const l = keepLatest(() => { loads++; return new Promise<string>((r) => { finish = r; }); });
    const a = l.refresh();
    const b = l.refresh();
    assert.equal(loads, 1);
    finish('figures');
    assert.deepEqual(await Promise.all([a, b]), ['figures', 'figures']);
  });
  it('keeps the last value when a load fails, and loads again next time', async () => {
    let fail = false;
    const l = keepLatest(async () => { if (fail) throw new Error('no server'); return 'ok'; });
    await l.refresh();
    fail = true;
    await assert.rejects(l.refresh(), /no server/);
    assert.equal(l.last, 'ok');
    fail = false;
    assert.equal(await l.refresh(), 'ok', 'not stuck on the failed load');
  });
});
