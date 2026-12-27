# ADR-0057: A local certificate authority for the phone

- **Status:** Accepted
- **Date:** 2026-12-27
- **Amends:** ADR-0033 (phone access: decision 3, its certificate)

## Context

The phone listener speaks HTTPS with a self-signed certificate (ADR-0033), accepted on the
phone by going past the browser's warning. That is enough to read the collection at home, but
the browser does not count it as trusted: it refuses a page so served what only trusted
pages get, a service worker among them, which is what would let the page open away from home
(ADR-0058). A new certificate (every two years, or when the computer's address changes) also
brings the warning back.

Options considered:

- **Trust the self-signed certificate itself on the phone:** Android installs a certificate
  as trusted only as a certificate authority; and each renewal would mean installing again.
- **A certificate from a public authority** (Let's Encrypt, validated by DNS for a name of the
  owner's pointing at the private address): trusted with nothing installed, but it needs a
  domain, its DNS provider's API and an ACME client, a new dependency.
- **An app wrapping the page** (Capacitor), pinning the certificate: nothing installed in the
  system, but a whole new toolchain and an APK to rebuild for every change.
- **A local certificate authority, limited to the home network** (chosen): installed once,
  it makes every certificate it signs trusted, renewals and new addresses included.

## Decision

1. **The server keeps its own certificate authority** in the `phone-access` folder:
   `ca.pem` and `ca-key.pem` (readable by the owner only), made with the standard library
   when there are none: an ECDSA P-256 key, valid ten years, able to sign server
   certificates only (`CA:TRUE`, path length 0, key usage *certificate sign*).
2. **It is limited by name constraints** (critical): it can vouch only for `localhost`, the
   computer's name and the private IPv4 ranges (`10.0.0.0/8`, `172.16.0.0/12`,
   `192.168.0.0/16`, `127.0.0.0/8`). A certificate it signed for any other name or address,
   a bank's for instance, is refused by the browser even if its key were stolen.
3. **The listener's certificate is signed by it**, valid one year, naming `localhost`, the
   computer's name and its private addresses as before. It is renewed, without a new
   authority, when it is about to expire (30 days), when it does not name an address of the
   computer or when another authority signed it. Only when the computer's name changes is a
   new authority made, the name being in its constraints.
4. **The phone downloads the authority** at `/ca.crt` on the phone listener, before signing
   in too (it is public): DER, `application/x-x509-ca-cert`. It is installed once, in Android
   as a *CA certificate* (Settings → Security → Encryption & credentials → Install a
   certificate; the place changes between versions, so the page says to search Settings for
   it). While the browser refuses the service worker, the phone's page shows a note linking to
   it, with those steps, which can be closed.
5. **The panel on the computer** shows the authority's SHA-256 fingerprint beside the
   certificate's, to compare with the one the phone shows when installing it.

## Consequences

- Once the authority is installed, the phone opens the page with no warning, now and after
  every renewal, and the browser lets it work offline (ADR-0058).
- Android shows a lasting notice that the network may be monitored, as for any authority a
  user installs. Apps do not trust authorities a user installs unless they choose to (since
  Android 7), so other apps' connections are untouched; an app may still complain that one is
  installed: removing it (Settings → Security → Trusted credentials → User) undoes this.
- The authority's key is a secret of the computer: it stays in `phone-access`, never served.
  With it, someone could sign certificates for the home network's addresses only.
- The first start after this change makes the authority and a new certificate: phones warn
  once more, until the authority is installed. The log says so, and where to get it.
- The phone keeps the certificate's lifetime short (one year instead of two): renewals cost
  nothing once the authority is installed.
