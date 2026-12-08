# ADR-0024: Themes

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

The interface follows the operating system's light or dark setting (`prefers-color-scheme`)
and offers no way to choose. Its colours already come from a handful of CSS variables in
`base.css`, with a second set for dark, though about a dozen colours, the fonts and the
corner radius are still written in place.

The owner wants to switch the look at will, between the current light and dark and themes
with a character of their own: classic desktops (Windows 95, XP and 7, Aero, Mac System 6 and
Platinum, Ubuntu), retro screens (MS-DOS, green and amber phosphor terminals, Game Boy) and
themes for comfort (Solarized light and dark, sepia paper, high contrast). Several of these
are more than colours: bevelled buttons and title bars, translucent panels, a monospaced font.

## Decision

1. **A theme is a CSS file**, `web/static/css/themes/<key>.css`, whose rules all start with
   `:root[data-theme="<key>"]`. It sets the palette variables of `base.css` (every one of
   them) and may set the shape and type ones (font, monospaced font, radius, the text on the
   accent, the backdrop) and restyle components. Light is the base itself and has no file.
   The themes: `light`, `dark`, `win95`, `xp`, `win7`, `aero`, `system6`, `platinum`,
   `ubuntu`, `dos`, `terminal`, `amber`, `gameboy`, `solarized-light`, `solarized-dark`,
   `sepia`, `contrast`.
2. **The page applies one theme**: `data-theme` on `<html>` names it. The choice can also be
   `system`, which applies `light` or `dark` as the operating system says and follows it when
   it changes.
3. **Choosing**: a selector in the top bar, its themes in groups (basic, desktops, retro,
   comfort), changes the theme at once, without reloading.
   The choice is kept in the browser (`localStorage`), so each browser can have its own.
4. **The default comes from the configuration**: `theme` in the config file (`system` when
   absent). The browser's own choice wins over it. The selector marks the configured theme
   with ★, and choosing it forgets the browser's choice, so the browser follows the
   configuration if it changes. An unknown `theme` is reported at start and replaced by
   `system`.
5. **The server knows the themes** from the files in `css/themes/`: when it serves the page it
   adds a stylesheet link per theme, the list of themes and the configured default to
   `<html>`. Adding a theme is adding its file and its name in the selector's labels.
6. **No flash of the wrong theme**: a few lines of script in `<head>` apply the browser's
   choice, or else the default, before the page is drawn.
7. **No fonts are bundled and nothing is copied from the systems imitated**: the retro themes
   use the fonts the computer has (Tahoma for Windows 95 and XP, Segoe UI for Windows 7 and Aero, Geneva or
   Verdana for Platinum, Ubuntu or ChicagoFLF when installed) and their colours, borders and
   gradients, never their icons or logos.
8. **Translucency (Windows 7, Aero) only on the top bar, cards and drawer**, not on table rows, since
   blurring what is behind is costly on large screens.
9. **Scroll bars follow the theme.** Every theme colours them through two variables
   (`--scroll-thumb`, `--scroll-track`, set with `scrollbar-color`). The classic desktops
   (Windows 95, XP, 7, Platinum, System 6) also draw their own, with arrow buttons, through
   `::-webkit-scrollbar` inside `@supports selector(::-webkit-scrollbar)`, where they reset
   `scrollbar-color`: Chrome ignores those rules wherever it is set. The page does not keep
   the space of its scroll bar: an empty gutter shows the desktop of the theme beside the
   window (Windows 95's teal), so the page may shift when it grows past the window.

## Consequences

- The look can be changed in a moment, per browser, with a default for all of them.
- Each theme has to be checked on every screen when the interface changes; a test makes sure
  every theme sets every palette variable and has a name in the selector, so a new variable or
  theme cannot be left half done.
- Colours written in place in the stylesheets become variables, so the themes reach them.
- The retro themes are close to the originals, not identical: without their fonts, text
  metrics differ.
- Firefox only colours the scroll bars of the classic desktops; Chrome and Edge draw them
  whole. Overlay scroll bars (macOS, phones) keep their own look.
