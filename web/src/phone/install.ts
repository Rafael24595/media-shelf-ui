// The phone page's own Install button (ADR-0060): shown only once the browser says the page
// can be installed as an app (beforeinstallprompt), which also tells whether it can; it
// opens the browser's own install dialog. Installed, or opened as the app, it is not shown.

// The browser's event, not in the DOM's types yet.
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// The button, as offerInstall uses it: the page's <button>, a fake in the tests.
export interface InstallButton {
  hidden: boolean | string; // the DOM's type: 'until-found' too
  addEventListener(type: 'click', fn: () => void): void;
}

// offerInstall shows the button while the browser offers to install the page, from events
// on target (the window).
export function offerInstall(button: InstallButton, target: EventTarget = window): void {
  let offered: InstallPrompt | null = null;
  target.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // the page's button, in place of the browser's own banner
    offered = e as InstallPrompt;
    button.hidden = false;
  });
  target.addEventListener('appinstalled', () => {
    offered = null;
    button.hidden = true;
  });
  button.addEventListener('click', () => {
    const prompt = offered;
    if (!prompt) return;
    offered = null; // a prompt opens once; the browser offers again if it is dismissed
    button.hidden = true;
    void prompt.prompt().catch(() => {});
  });
}
