// A panel that opens under its button in the top bar (the sync's details, the settings): a
// click on the button opens or closes it; a click elsewhere, Escape or following a link in it
// closes it, Escape giving the focus back to the button.

export interface Popover {
  close(): void;
}

export function popover(button: HTMLElement, panel: HTMLElement): Popover {
  const set = (open: boolean) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  set(false);
  button.addEventListener('click', () => set(panel.hidden === true));
  document.addEventListener('click', (e) => {
    const t = e.target as Node;
    if (!panel.hidden && !panel.contains(t) && !button.contains(t)) set(false);
  });
  panel.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) set(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    const inside = panel.contains(document.activeElement);
    set(false);
    if (inside) button.focus();
  });
  return { close: () => set(false) };
}
