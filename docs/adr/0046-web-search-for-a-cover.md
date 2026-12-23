# ADR-0046: A web search for a cover beside Find cover

- **Status:** Accepted
- **Date:** 2026-12-20
- **Follows:** ADR-0015 (item images), ADR-0016 (cover sources), ADR-0043 (Wikipedia previews)

## Context

The automatic cover sources give small images for films (Wikipedia's are non-free, so kept
small) or need an account with personal data (TMDB asks for a name, an address and a phone
for its key; IGDB needs a Twitch account with two-step verification). The owner will not give
those. Better covers are on the web, but:

- Google's only image search API, the Custom Search JSON API, is closed to new customers and
  ends on 1 January 2027.
- Reading Google's or Amazon's pages from the server breaks their terms, runs into captchas
  and breaks whenever the pages change; paid search APIs do the same behind a fee.
- Amazon's Creators API (PA-API's successor) needs an affiliate account with ten sales in the
  last 30 days, and its terms want images served from Amazon and kept current, not saved.

## Decision

- **A link, not a source, and only if configured:** `covers.search` in the configuration names
  a web search and its address, with `{query}` where the search goes. With it, the images
  section of an item's drawer has in its header a link of that name (`Google Images ↗`),
  before its buttons (Upload images…, Find cover…), which stay together. It is always there,
  with a cover or without one: looking for a better cover than the one set is what it is
  most for. Without it there is no link.

  ```json
  "covers": {
    "search": { "name": "Google Images", "url": "https://www.google.com/search?tbm=isch&tbs=isz:l&q={query}" }
  }
  ```

  `tbs=isz:l` asks Google for large images only. The address must be http(s) and hold
  `{query}`; any search engine works.
- **How it opens** is configured too: in a new tab (`"open": "tab"`, the default), or in a
  window of its own (`"open": "window"`), `width` × `height`, each in pixels (`800`) or as a
  share of the screen (`"40%"`), worked out on each search on the screen the browser is on,
  so it suits a laptop as well as a large monitor; `"40%"` × `"100%"` by default, never larger
  than the screen. It sits against the left edge of the screen: the drawer opens on the right,
  so it stays in view to drop the image on. A window already open keeps the size and place the owner gave it. Every search uses the same window, found again by its name: the next
  item's search replaces the last one instead of piling windows up. A browser that blocks the
  window opens a tab.
- **The window keeps its opener**, which reusing it needs: with the opener cut, the browser can
  neither find the window again by its name nor close it, and every search would leave a
  window behind. The cost: the page shown there (the configured search, or a page reached
  from it) could send media-shelf's tab to another address. The owner chose reuse; the search
  is the one they configure.
- **The query** is the item's title as owned (`edition_title`, else `original_title`),
  quoted, its year and "cover": `"Gladiator: El gladiador" 2000 cover`. Not the format (a DVD
  and a Blu-ray mostly share their cover, and naming one left out good results of the other),
  nor, for a game, the platform: tried, it narrowed the results more than it helped.
- The link opens in a new tab. The owner picks the image, saves it and uploads it (or drops it
  on the section), as any image. Nothing is fetched by the app; no key, no account, no
  dependency. It shows even without cover sources: it needs none.

## Consequences

- Covers as good as the web has, chosen by the owner, at the cost of saving and uploading by
  hand.
- If the search engine changes its address or parameters, only the configuration changes.
