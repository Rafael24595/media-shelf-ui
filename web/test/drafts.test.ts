import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { forget, keep } from '../src/core/drafts.js';

// a stand-in for a text box or a checkbox: keep() only uses its value, type and listeners
function control(type = 'textarea', value = '') {
  const listeners: Record<string, () => void> = {};
  return {
    type, value, checked: false,
    addEventListener: (event: string, fn: () => void) => { listeners[event] = fn; },
    fire: (event: string) => listeners[event]?.(),
  };
}

describe('keep', () => {
  it('gives a text box back what was written in its previous copy', () => {
    const first = keep(control(), 'REQ-1/note');
    first.value = 'medio comentario';
    first.fire('input');
    const again = keep(control('textarea', ''), 'REQ-1/note');
    assert.equal(again.value, 'medio comentario');
  });
  it('gives a checkbox back its state', () => {
    const first = keep(control('checkbox'), 'REQ-1/op/2');
    first.checked = true;
    first.fire('change');
    assert.equal(keep(control('checkbox'), 'REQ-1/op/2').checked, true);
  });
  it('leaves the value given when nothing was written', () => {
    assert.equal(keep(control('textarea', 'desde los datos'), 'REQ-9/note').value, 'desde los datos');
  });
});

describe('forget', () => {
  it('drops the drafts of one id only', () => {
    const a = keep(control(), 'REV-0001/resolution'); a.value = 'a'; a.fire('input');
    const b = keep(control(), 'REV-0002/resolution'); b.value = 'b'; b.fire('input');
    const c = keep(control(), 'REV-00011/resolution'); c.value = 'c'; c.fire('input');
    forget('REV-0001');
    assert.equal(keep(control('textarea', ''), 'REV-0001/resolution').value, '');
    assert.equal(keep(control('textarea', ''), 'REV-0002/resolution').value, 'b');
    assert.equal(keep(control('textarea', ''), 'REV-00011/resolution').value, 'c');
  });
});
