// Light or dark on the phone (ADR-0071): automatic (as the phone says), light or dark, chosen
// with the header's button and kept on the phone. phone.html applies the choice before the
// page is drawn, with the same rule as resolve; this keeps it up to date.

export type Choice = 'auto' | 'light' | 'dark';
export type Scheme = 'light' | 'dark';

export const STORAGE_KEY = 'media-shelf.phone-scheme';
const ORDER: Choice[] = ['auto', 'light', 'dark'];
// the bar of the phone's system, as the page's background (phone.css)
const BAR: Record<Scheme, string> = { light: '#fffdfa', dark: '#211d1a' };
const NAME: Record<Choice, string> = { auto: 'automatic', light: 'light', dark: 'dark' };

// asChoice reads a stored choice; anything else is automatic.
export const asChoice = (v: string | null | undefined): Choice => (v === 'light' || v === 'dark' ? v : 'auto');

// next is the choice a tap moves to: automatic, light, dark, and round again.
export const next = (c: Choice): Choice => ORDER[(ORDER.indexOf(c) + 1) % ORDER.length]!;

// resolve is the scheme a choice draws, as the phone prefers dark or not.
export const resolve = (c: Choice, prefersDark: boolean): Scheme => (c === 'auto' ? (prefersDark ? 'dark' : 'light') : c);

// label tells what the button shows and what a tap does.
export const label = (c: Choice): string => `Light or dark: ${NAME[c]} (tap for ${NAME[next(c)]})`;

function stored(): Choice {
  try { return asChoice(localStorage.getItem(STORAGE_KEY)); } catch { return 'auto'; } // storage blocked
}

function store(c: Choice): void {
  try {
    if (c === 'auto') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, c);
  } catch { /* storage blocked: for this visit only */ }
}

// setUpScheme wires the button: it shows the choice, a tap moves to the next; automatic
// follows the phone when it changes.
export function setUpScheme(button: HTMLButtonElement): void {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let choice = stored();
  const apply = () => {
    const scheme = resolve(choice, dark.matches);
    const root = document.documentElement;
    root.dataset.scheme = scheme;
    root.dataset.schemeChoice = choice;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[scheme]);
    button.title = label(choice);
    button.setAttribute('aria-label', label(choice));
  };
  button.addEventListener('click', () => {
    choice = next(choice);
    store(choice);
    apply();
  });
  dark.addEventListener('change', apply);
  apply();
}
