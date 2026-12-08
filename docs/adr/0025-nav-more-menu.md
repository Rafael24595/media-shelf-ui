# ADR-0025: A More menu for the links that do not fit in the top bar

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

The top bar holds the brand, up to ten links (summary, the five collections, wishlist,
review queue, photos, proposals), the sync bar, the validation badge and the theme selector.
The links need about 930 pixels, so on screens of 1280 or 1366 pixels they no longer fit,
and the bar scrolled sideways with a scroll bar of its own. In the themes that draw their own
scroll bars that bar was 16 pixels high, and in every theme scrolling a menu hides links
without saying so.

Other ways out were weighed: grouping the collections under one menu (a click more for
what is used most, on every screen, also where everything fits); two rows of links (a top
bar of varying height, while the stuck table header is placed by it); and making room only
(hiding counts, a smaller theme selector), which helps but still overflows below some width.

## Decision

1. **The bar never scrolls.** The links that fit stay in it, in their order; the rest go to
   the menu of a **More** button at the end of the links, which appears only when needed.
2. **Which fit** is decided by `core/navfit.ts` (`fitLinks`), a function without DOM: from the
   links' widths, the room, the width of More and the gap, all the links if they fit,
   otherwise as many as fit beside More.
3. **When**: the bar is laid out again when it is drawn, when its width changes (window, sync
   bar, badge) and when the theme changes, since fonts and paddings change the links'
   widths.
4. **More is marked as current** when the page shown is one of its links.
5. **The menu** is a disclosure: a button with `aria-expanded` and the list of links, opened
   by click, Enter or Space, reached with Tab, and closed by Escape (focus back on More), a
   click outside or choosing a link. It sits inside the `<nav>`, so its links stay in the
   navigation landmark, but is placed below the button in the top bar.
6. **Themes** style More like the bar's links (`#nav > :is(a, .more)`); the menu takes the
   theme's panel, lines and shadow, and a theme may restyle it (Windows 95 and 7 do).

## Consequences

- Every link is one or two clicks away at any width, with no scroll bar in the top bar.
- The links are measured in the page, so the layout depends on fonts being loaded; it is
  laid out again once they are.
- A new theme that styles the bar's links has to include More in the same rule.
