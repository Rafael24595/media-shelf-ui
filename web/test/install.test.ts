import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { type InstallButton, offerInstall } from '../src/phone/install.js';

class FakeButton implements InstallButton {
  hidden = true;
  private clicks: (() => void)[] = [];
  addEventListener(_: 'click', fn: () => void) { this.clicks.push(fn); }
  click() { for (const fn of this.clicks) fn(); }
}

// The browser's event: prompt() opens its dialog.
function offer(): Event & { prompted: number; prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' }> } {
  const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompted: number; prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' }> };
  e.prompted = 0;
  e.prompt = async () => { e.prompted++; };
  e.userChoice = Promise.resolve({ outcome: 'accepted' });
  return e;
}

describe('offerInstall', () => {
  it('shows nothing until the browser says the page can be installed', () => {
    const button = new FakeButton();
    offerInstall(button, new EventTarget());
    assert.equal(button.hidden, true);
    button.click(); // nothing to open
  });
  it('shows the button then, in place of the browser\'s banner, and opens its dialog once', () => {
    const button = new FakeButton();
    const win = new EventTarget();
    offerInstall(button, win);
    const e = offer();
    win.dispatchEvent(e);
    assert.equal(e.defaultPrevented, true, 'the browser\'s own banner is not shown');
    assert.equal(button.hidden, false);
    button.click();
    button.click();
    assert.equal(e.prompted, 1, 'a prompt opens once');
    assert.equal(button.hidden, true);
  });
  it('comes back when the browser offers again, and goes once the app is installed', () => {
    const button = new FakeButton();
    const win = new EventTarget();
    offerInstall(button, win);
    win.dispatchEvent(offer());
    button.click();
    win.dispatchEvent(offer()); // dismissed: offered again
    assert.equal(button.hidden, false);
    win.dispatchEvent(new Event('appinstalled'));
    assert.equal(button.hidden, true);
  });
});
