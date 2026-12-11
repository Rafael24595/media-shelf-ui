# ADR-0034: Each phone signs in on its own, and the access can be paused

- **Status:** Accepted
- **Date:** 2026-12-11
- **Amends:** ADR-0033, decisions 4 (what the cookie holds) and 7 (the panel)

## Context

Under ADR-0033 a phone gives the code once and keeps it in a cookie: every phone holds the
same secret, so the computer cannot tell them apart, list them or sign one out, and the only
way to shut a phone out is a new code, which signs out every phone. The owner also wants to
stop the phone's access from the computer at once, without editing the configuration and
starting again.

## Decision

1. **A key per phone.** Giving the right code no longer stores the code in the cookie: the
   server makes a random key of 256 bits for that phone and the cookie holds it (`Secure`,
   `HttpOnly`, `SameSite=Strict`, one year, as before). The code only lets a new phone in.
2. **The phones the server knows**, in `phone-access/devices.json` (readable by the owner
   only), each with:
   - an id (`DEV-0001`…), never reused;
   - the SHA-256 of its key, never the key: the file does not let anyone in;
   - a name: what its browser says it is (`Android · Chrome`, `iPhone · Safari`) until the
     owner gives it one;
   - when it signed in, when it was last seen and from which address.

   The last time seen is kept in memory and written at most once a minute, not on every
   request. A key that matches no phone of the file is no key: its phone gets the code page.
3. **On the computer's panel** (*Phone access*):
   - the list of phones, last seen first, with **Rename** and **Sign out** for each; a phone
     signed out leaves the file and has to give the code again;
   - **Pause**: the phone's listener answers every request with a page that says the access
     is paused on the computer (503), phones and code page alike, until **Resume**. The pause
     is kept (`phone-access/paused`), so it lasts across restarts; the listener keeps running,
     so resuming needs no restart;
   - **New code** stops the old code from letting new phones in; the phones signed in stay
     in. **Sign out every phone** empties the list.
4. These routes stay the computer's only, as the rest of the panel's (ADR-0033). The API
   never gives a key or its hash.

## Consequences

- Each phone can be seen and shut out on its own, and the whole access stopped and resumed
  from the computer.
- The settings menu says whether the access is on, off or paused.
- The name taken from the browser is a guess: browsers say less and less (Chrome on Android
  no longer gives the model), and any browser can say anything. Renaming is how the owner
  tells two alike phones apart.
- The server writes to `phone-access/` while running (the list of phones, the pause), not
  only at start.
- The phones signed in under ADR-0033 hold the code in their cookie, which is no key: they
  give the code once more after the update.
- ADR-0033 stands otherwise: the listener, its certificate, what a phone may read and send.
