# ADR-0073: Versioned icon addresses

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** ADR-0060 (the installed app's icon)

## Context

ADR-0070 drew a new icon at the same addresses (`/icons/icon-512.png`…), and the app installed
on the phone kept the old one. Since Chrome 144, Chrome takes an installed app's icons as
unchanged while the manifest's `icons` field is the one it last applied, and does not even
download them: a new drawing at the old address is never seen. A change of address is; being a
large change, the user confirms it ("Review app update", in the app's menu).

## Decision

1. **The icons' addresses carry a version** (`?v=2`), the same in the manifest and in the
   page's `apple-touch-icon`. The server and the offline copy take the address with it as the
   same file.
2. **A new icon bumps the version.** A test checks that every icon has the same one, that it
   is a file there is, and that the page's matches.

## Consequences

- After an icon changes, the installed app offers the new one once, in its menu; until the
  user accepts it, the old one stays.
- Uninstalling and installing again still takes the icon there is at once.
