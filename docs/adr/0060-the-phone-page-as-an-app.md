# ADR-0060: The phone page as an app

- **Status:** Accepted
- **Date:** 2026-12-27
- **Follows:** ADR-0033 (phone access), ADR-0057 (a local certificate authority), ADR-0058
  (the phone's page offline)

## Context

With the authority installed and the service worker in place (ADR-0057, ADR-0058), Chrome
on Android still offered only a shortcut to the page, not to install it: a page is
installable only with a web app manifest naming it and giving PNG icons of 192 and 512
pixels. Installed, the page opens from the launcher as an app of its own, in its own
window, with no address bar, and Android is likelier to keep its copy (ADR-0058).

The browser fetches the manifest and its icons without the cookie, as it fetches the service
worker: the phone's guard would answer them with the code page.

## Decision

1. **`/phone.webmanifest`** describes the app: `media-shelf`, started at `/` with `/` its
   scope (the service worker's), `standalone`, upright, with the page's colours. It is
   served as `application/manifest+json`, a type Go and Windows may not know.
2. **Its icons are in `/icons/`**: the favicon's design (ADR-0026) at 192 and 512 pixels,
   and a maskable one at 512 with the mark inside the safe circle, the accent to the edges,
   which Android crops to its launcher's shape. Their SVG sources are next to them;
   the PNGs were rendered from them once, with Chrome, and are kept as they are.
3. **The phone's page links to them** (`<link rel="manifest">`, `apple-touch-icon`) and gives
   the bar's colour, light and dark (`theme-color`).
4. **The guard serves the manifest and the PNG icons signed in or not**, as it serves the
   phone's scripts (ADR-0058): they describe the app and hold no data.
5. **The page has its own *Install* button** in its bar, shown only when the browser fires
   `beforeinstallprompt`, its word that the page can be installed; it opens the browser's
   install dialog, in place of the browser's own banner, and goes once the app is installed
   or opened as one. Its showing or not also tells, without debugging the phone, whether the
   browser takes the page as installable.

## Consequences

- Chrome offers *Install app*; the app opens from the launcher, offline too.
- The app belongs to the address it was installed from, `https://<address>:8738`. If the
  computer's address on the home network changes, the authority still vouches for the new one
  but the installed app, and its copy, stay with the old address: it must be installed again
  from the new one. A fixed address for the computer in the router (a DHCP reservation)
  avoids it.
- Changing the icons means rendering the PNGs again from their SVGs.
