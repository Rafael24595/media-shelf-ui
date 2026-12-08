// Themes (ADR-0024): which one applies, the browser's choice and the selector's names. The
// server lists the themes and the configured default on <html> (data-themes,
// data-theme-default); a script in <head> applies the theme before the page is drawn, with the
// same rules as applyTheme.

// THEME_GROUPS names the themes in the selector, grouped and in its order. Every theme file
// (css/themes/<key>.css) needs a name here.
export const THEME_GROUPS: { label: string; themes: Record<string, string> }[] = [
  { label: 'Basic', themes: { system: 'System (light or dark)', light: 'Light', dark: 'Dark' } },
  {
    label: 'Desktops', themes: {
      win95: 'Windows 95', xp: 'Windows XP', win7: 'Windows 7', aero: 'Aero', system6: 'Mac System 6', platinum: 'Platinum', ubuntu: 'Ubuntu',
    },
  },
  { label: 'Retro', themes: { dos: 'MS-DOS', terminal: 'Terminal', amber: 'Amber', gameboy: 'Game Boy' } },
  {
    label: 'Comfort', themes: {
      'solarized-light': 'Solarized light', 'solarized-dark': 'Solarized dark', sepia: 'Sepia', contrast: 'High contrast',
    },
  },
];

// THEME_LABELS is every theme's name, whatever its group.
export const THEME_LABELS: Record<string, string> = Object.assign({}, ...THEME_GROUPS.map((g) => g.themes));

export const STORAGE_KEY = 'media-shelf.theme';

// ThemePage is what the theme needs from the page, so that it can be tested without one.
export interface ThemePage {
  themes: string[];      // offered, as the server lists them
  configured: string;    // the configured default
  prefersDark: boolean;  // what the operating system says
  stored: string | null; // the browser's choice, if any
}

// choiceOf is the theme chosen: the browser's when it is offered, else the configured one.
export function choiceOf(p: ThemePage): string {
  if (p.stored && p.themes.includes(p.stored)) return p.stored;
  return p.themes.includes(p.configured) ? p.configured : 'system';
}

// appliedTheme is the theme drawn for a choice: system is light or dark.
export const appliedTheme = (choice: string, prefersDark: boolean): string =>
  choice === 'system' ? (prefersDark ? 'dark' : 'light') : choice;

// DEFAULT_MARK follows the name of the configured theme in the selector.
export const DEFAULT_MARK = '★';

// configuredTheme is the configured default when the page offers it, else system.
const configuredTheme = (p: ThemePage): string => (p.themes.includes(p.configured) ? p.configured : 'system');

// ThemeOption is one entry of the selector, in a group.
export interface ThemeOption { value: string; text: string; group: string }

// themeOptions are the selector's entries: every theme offered by group, in THEME_GROUPS's
// order, themes with no name last in an «Other» group; the configured default carries
// DEFAULT_MARK.
export function themeOptions(p: ThemePage): ThemeOption[] {
  const named: [string, string, string][] = THEME_GROUPS.flatMap((g) =>
    Object.entries(g.themes).filter(([value]) => p.themes.includes(value)).map(([value, text]): [string, string, string] => [value, text, g.label]));
  const other = p.themes.filter((v) => !THEME_LABELS[v]).map((v): [string, string, string] => [v, v, 'Other']);
  const def = configuredTheme(p);
  return [...named, ...other].map(([value, text, group]) => ({ value, text: value === def ? `${text} ${DEFAULT_MARK}` : text, group }));
}

// storedChoice is what the browser keeps for a theme chosen: nothing for the configured
// default, so that the browser follows the configuration if it changes.
export const storedChoice = (choice: string, p: ThemePage): string | null => (choice === configuredTheme(p) ? null : choice);

// --- the page ---

const root = (): HTMLElement => document.documentElement;
const darkQuery = (): MediaQueryList => matchMedia('(prefers-color-scheme: dark)');

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // storage blocked: the default applies
  }
}

function page(): ThemePage {
  return {
    themes: (root().dataset.themes || 'system light').split(' ').filter(Boolean),
    configured: root().dataset.themeDefault || 'system',
    prefersDark: darkQuery().matches,
    stored: readStored(),
  };
}

function applyTheme(): void {
  const p = page();
  root().dataset.theme = appliedTheme(choiceOf(p), p.prefersDark);
}

// setTheme keeps the browser's choice (choosing the configured default forgets it) and draws it.
export function setTheme(choice: string): void {
  const stored = storedChoice(choice, page());
  try {
    if (stored) localStorage.setItem(STORAGE_KEY, stored);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage blocked: the theme applies until the page is reloaded
    root().dataset.theme = appliedTheme(choice, darkQuery().matches);
    return;
  }
  applyTheme();
}

// startThemes fills the selector and follows the operating system while the theme is system.
export function startThemes(select: HTMLSelectElement): void {
  const p = page();
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const o of themeOptions(p)) {
    let g = groups.get(o.group);
    if (!g) {
      g = Object.assign(document.createElement('optgroup'), { label: o.group });
      groups.set(o.group, g);
      select.append(g);
    }
    g.append(new Option(o.text, o.value));
  }
  select.value = choiceOf(p);
  select.title = `Theme (${DEFAULT_MARK} the configured default)`;
  select.addEventListener('change', () => setTheme(select.value));
  darkQuery().addEventListener('change', applyTheme);
  applyTheme();
}
