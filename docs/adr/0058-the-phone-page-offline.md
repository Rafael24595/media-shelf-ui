# ADR-0058: The phone's page offline

- **Status:** Accepted
- **Date:** 2026-12-27
- **Follows:** ADR-0033 (phone access), ADR-0035, ADR-0057 (a local certificate authority)
- **Amended by:** ADR-0059 (small cover thumbnails, kept too)

## Context

Away from home the phone's page cannot reach the computer, and the browser shows that the
site cannot be reached, when what the owner needs most there is to know whether a title is
already owned. A copy downloaded by hand would pile up files and go stale unnoticed.

## Decision

1. **A service worker** (`/js/phone/sw.js`, from `web/src/phone/sw.ts`, answering for the
   whole page: the server sends `Service-Worker-Allowed: /` with it) keeps a copy of the page
   and of what it reads at start: its files, the schema, the items, the queue, the requests,
   the wishlist and the lists of photos and thumbnails. Its rules are in
   `web/src/phone/offline.ts`, apart from the worker, so the tests run them.
   Every request goes to the server first; what comes back replaces the copy; when the
   server does not answer (in 4 seconds, or at all), the copy answers. Once it has not, the
   copy answers at once for the next 30 seconds while the server is asked meanwhile, its
   first answer ending them: away from home the home address hangs instead of failing, and
   the page's files, asked one after another, each waited the 4 seconds (a reload took up
   to a minute; now about 4 seconds, the first one). The images and
   thumbnails are not kept: away from home the items show the outline of their kind. Only the
   phone's real page is kept, never the page that asks for the code or says the access is
   paused (they carry `X-Media-Shelf-Page`). When the server asks for the code, the phone was
   signed out: the copy is deleted.
   The browser fetches the worker and what it imports without the cookie (it is
   `SameSite=Strict`), so the phone's scripts (`/js/phone/*.js`) are served signed in or not:
   they are code, not data. The cookie stays strict.
2. **The first visit keeps everything**: once the service worker is in charge, the page hands
   it the addresses it has loaded, which it fetches and keeps, so the next visit away from
   home has it all.
3. **The page says when it shows the copy**: a note at the top, *Offline · as of 27 Dec,
   10:57*, the time the oldest list shown was read from the server. The worker tells the page
   whether each data answer came from the server or from the copy; `navigator.onLine` is not
   used, as it says nothing about reaching the computer. An image that fails meanwhile is
   hidden, leaving the outline of its kind.
4. **What needs the server is closed while offline**: the buttons that send photos, the
   page's only write, are disabled and say that they need the home network.
5. **The copy is asked to persist** (`navigator.storage.persist()`), so the browser does not
   clear it to free space.
6. Without the authority of ADR-0057 installed, the browser does not let the service worker
   in: the page works as before, at home only, and shows a note linking to the authority.

## Consequences

- The same address, or the page added to the home screen, opens away from home, with the
  lists as last seen at home; looking up works as there.
- The copy is as fresh as the last visit at home, and says so.
- About a few hundred kilobytes kept on the phone, replaced on each visit, never piling up.
- Signing a phone out on the computer deletes its copy only the next time it reaches the
  computer: a lost phone keeps the lists as last seen. They are the collection's lists, not
  the photos nor any secret.
