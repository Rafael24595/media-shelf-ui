# ADR-0062: The phone's cookie, Lax and renewed

- **Status:** Accepted
- **Date:** 2026-12-28
- **Amends:** ADR-0033 (phone access: the cookie), ADR-0058 (the copy forgotten when signed out)

## Context

Installed as an app (ADR-0060), the phone page asked for the code again when opened from
the launcher, though the computer still knew the phone: its cookie was `SameSite=Strict`,
and an app opened from the launcher, a link in another app or the QR reaches the page as a
navigation from outside, which a Strict cookie is not sent with. The phone, with no key,
was taken for a new one: the code was asked for and, worse, the page asking for it told the
service worker the phone was signed out, so the copy offline was forgotten.

The cookie lasted a year from the sign-in, and ran out then, used or not.

## Decision

1. **The cookie is `SameSite=Lax`.** It is sent with any navigation to the page, from
   wherever it starts, and still not with another site's requests that are not navigations
   (a form posted to it, a fetch): the one write open to the phone, sending photos, stays
   out of another site's reach. The listener answers the home network only, the cookie is
   `Secure` and `HttpOnly`, and nothing else can read it.
2. **It is given again with every answer to a signed-in phone**, for a year from then: it
   never runs out while the phone is used, and a cookie kept as Strict becomes Lax on the
   phone's next request that carries it.
3. **The code page says why it is asked for** (`X-Media-Shelf-Page`): `code` when the phone
   sent no key, `signed-out` when it sent one the computer no longer knows. The service
   worker forgets the copy only for `signed-out`: a cookie not sent loses nothing.
4. The code and paused pages fit the visible height (`100dvh`), and do not scroll.

## Consequences

- Opened from the launcher, the installed app is signed in.
- A phone whose cookie is lost (its site data cleared) keeps its copy until it is given the
  code, or signed out on the panel.
- The phone that was asked for the code meanwhile is on the panel twice: the old one can be
  signed out there.
