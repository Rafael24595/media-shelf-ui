# ADR-0033: Phone access on the home network

- **Status:** Accepted; decisions 4 and 7 amended by ADR-0034 (a key per phone, the pause); 2 and 6 by ADR-0035 (the phone reads the requests)
- **Date:** 2026-12-11

## Context

The interface listens on `127.0.0.1` only (`addr`, by default `127.0.0.1:8737`): nothing but the computer it runs on can
reach it, so it has no sign-in. Cataloguing means taking photos in another room, moving them
to the computer and uploading them, and checking whether a title is owned means going to the
computer. A phone on the same home network could do both, but opening the whole interface to
the network would let anyone on it change or delete the data.

## Decision

1. **A second, limited listener, off by default.** With `phone_access.addr` set in the
   configuration (e.g. `0.0.0.0:8738`), the server also listens there. The full interface
   stays on `addr` (`127.0.0.1`), unchanged.
2. **What the phone listener serves**, checked by the server for every request (an allowlist
   of method and path; anything else answers 403):
   - **Reading:** the schema, the items of every media type with their images and thumbnails,
     the review queue and the wishlist.
   - **One write: sending photos** to `.source/pending/` (to catalog) or `.source/review/`
     (for an open review-queue entry, named after it), through the existing upload
     (`POST /api/photos`, ADR-0029: a photo is never overwritten nor deleted, the same bytes
     are stored once). `wishlist/` is not offered. Only image files, at most 25 MB each.
   - Not served: editing, review requests and proposals, sync, cover search, validation,
     configuration, the API documentation.
3. **HTTPS only.** The phone listener speaks TLS, with Go's standard library (`crypto/tls`).
   Its certificate is **self-signed**, made by the server with the standard library: an ECDSA
   P-256 key and a certificate naming the computer's private IPv4 addresses and its host
   name, valid for two years. Both files are kept in the folder `phone-access` next to the
   configuration file (`cert.pem`, `key.pem`, the key readable by the owner only). At start
   the server makes a new one when there is none, when it is about to expire (30 days) or
   when the computer has a private address it does not name. The first visit from a phone
   shows the browser's warning about an unknown certificate, accepted once; a new
   certificate shows it again, so the computer's address should be fixed in the router.
   The panel on the computer (point 7) shows the certificate's SHA-256 fingerprint, to check
   that the certificate the phone warns about is this one.
4. **A code to get in.** A random code of 12 characters from an unambiguous alphabet, shown
   in groups (`K7M2-P9XQ-4DTR`, 60 bits), kept in the same folder (`phone-access/code`,
   readable by the owner only) and made when there is none. It is not a setting: the
   configuration file is the owner's and the server never rewrites it. The phone gives it once, scanning a QR code
   or typing it; the server answers with a cookie (`Secure`, `HttpOnly`, `SameSite=Strict`,
   one year) holding it. Without a valid code only the code page is served. A wrong code
   waits a second before answering, to slow down guessing. A new code signs out every phone.
5. **A QR code to open it.** The panel on the computer shows a QR code of
   `https://<address>:<port>/#code=<code>`. The code goes in the fragment, which the browser
   does not send: the page reads it, exchanges it for the cookie and removes it from the
   address bar. The QR code is made by **an encoder of our own** (`internal/qr`, standard
   library only): byte mode, error correction level M, versions 1 to 10 (up to 213 bytes,
   far more than an address needs), the eight masks scored by the standard's penalty rules,
   drawn as SVG. Its tests compare its output with fixtures checked by an independent
   decoder, and cover every step (Reed-Solomon codewords, format and version information,
   masks).
6. **The phone page.** The phone listener serves its own page, built for small screens with
   the same data code (`core/`): *Look up* (search across the media types and the wishlist,
   then the whole record, read only, in the sections of ADR-0032, with its images and copies)
   and *Photos* (the camera or the gallery, to pending/ or for an entry of the review queue).
   It follows the phone's light or dark setting, not the desktop themes.
7. **On the computer**, a *Phone access* panel (local listener only) shows whether it is on,
   the QR code, the addresses to open (the computer's private IPv4 addresses with the port),
   the code and the certificate's fingerprint, with a button for a new code. Turning it on
   or off is the configuration, read at start.

## Consequences

- Photos go from the phone straight to the folder, and the collection can be looked up
  anywhere at home.
- Anyone on the home network with the code can read the collection and add photos; nothing
  else. The traffic is encrypted, but the certificate is trusted by hand: a phone that accepts
  a warning without checking the fingerprint could be talking to another machine. Not meant
  for public networks or for exposing to the internet.
- Windows asks once to let the program through its firewall: it must be allowed on private
  networks only.
- The allowlist must be kept when routes are added: a new route is closed to the phone until
  it is listed, and a test checks every route against it.
- The QR encoder is code of our own to keep; it covers only what this needs (byte mode,
  level M, versions 1 to 10).
- The desktop interface does not become usable on a phone; that is a separate decision.
