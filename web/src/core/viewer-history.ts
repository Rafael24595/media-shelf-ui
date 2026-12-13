// The full-screen photo viewer as a step in the browser's history, like the drawer: opening
// it adds a step, so Back (Alt+←, the mouse button, the browser's arrow) closes it and leaves
// the page where it was; closing it another way (Esc, ✕, a tool) takes the step away again.
// No DOM here, so it can be tested: the history is passed in.

// HistoryLike is what is used of window.history.
export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | null): void;
  replaceState(data: unknown, unused: string, url?: string | null): void;
  back(): void;
}

type Marked = Record<string, unknown> & { viewer?: boolean };

const fields = (s: unknown): Marked => (s && typeof s === 'object' ? { ...(s as Marked) } : {});

// onViewerStep tells whether the current history entry is a viewer's step.
export const onViewerStep = (h: HistoryLike): boolean => Boolean(fields(h.state).viewer);

let shown: (() => void) | null = null; // closes the viewer shown, leaving the history alone
let ownPops = 0;                       // Backs this module asked for, not the user

// enterViewer records the open viewer and adds its step, keeping what the entry holds (the
// drawer's mark) so the page under it is drawn the same.
export function enterViewer(close: () => void, h: HistoryLike): void {
  shown = close;
  h.pushState({ ...fields(h.state), viewer: true }, '');
}

// leaveViewer takes the step away after the viewer closed by itself. It waits for the click
// that closed it to end: a tool that closes the viewer and follows a link has, by then,
// replaced the step with the new page (navigate does), and there is no step to take away.
export function leaveViewer(h: HistoryLike, later: (f: () => void) => void = (f) => setTimeout(f, 0)): void {
  shown = null;
  later(() => {
    // another viewer opened meanwhile keeps the step
    if (shown || !onViewerStep(h)) return;
    ownPops++;
    h.back();
  });
}

// viewerPopState handles a move through the history before the page is routed; true means
// it was the viewer's and the page stays as it is:
//   - the Back this module asked for;
//   - Back while the viewer is shown: it closes;
//   - Forward onto the step of a viewer already closed: there is nothing to show again, so
//     the mark goes and the page stays.
export function viewerPopState(h: HistoryLike): boolean {
  if (ownPops) {
    ownPops--;
    return true;
  }
  if (shown) {
    const close = shown;
    shown = null;
    close();
    return true;
  }
  if (onViewerStep(h)) {
    const { viewer: _, ...rest } = fields(h.state);
    h.replaceState(Object.keys(rest).length ? rest : null, '');
    return true;
  }
  return false;
}
