# ADR-0035: The phone reads the review queue, the photos and the proposals

- **Status:** Accepted
- **Date:** 2026-12-12
- **Amends:** ADR-0033, decision 2 (what the phone listener serves) and 6 (the phone page)

## Context

The phone page (ADR-0033) looks the collection up and sends photos. Away from the computer, at
the shelves, the owner also wants to see what is waiting: the open entries of the review queue
with their photos and questions, the photos already sent, and the requests with what the
reviewer proposed. Seeing them is reading; deciding is not. A proposal is checked against the
current data before it is applied, and applying or rejecting it changes the catalog: that
stays on the computer, where the check and the whole data are at hand.

## Decision

1. **One more route open to the phone: `GET /api/requests`**, the list of requests with their
   proposals and, once decided, their results. It is read only, like the rest of what the
   phone reads. `GET /api/requests/{id}` stays closed: what it adds is the check of each
   operation against the data, which only serves deciding. Creating, applying, rejecting,
   abandoning and deleting requests stay closed, as every other write but sending photos.
   The queue and the photos were already readable (ADR-0033).
2. **A Review tab on the phone**, between Look up and Photos, with a count of the proposals
   ready to decide:
   - **Queue** (`/review`): the entries, each with its first photo, description, reason and
     type, narrowed and ordered as the address says. The filters are the computer's, with
     the same parameters and defaults (`q`, `status`: the open ones unless asked, `reason`,
     `media`); the order (`order`) is the id, as on the computer, or the last added, or the
     reason. An entry (`/review/{id}`) shows its photos, description, question, fields and
     the rows it is related to, linked to their records, and, while open, the buttons that
     send it photos (camera or gallery) right there: they go to `review/` named after it and
     show among its photos, without leaving the entry. `/photos?entry={id}` still chooses
     the entry in Photos.
   - **Proposals** (`/proposals`): by default as on the computer, the requests that still
     need something, then the history, newest first, with their status. They can be narrowed
     to those ready to decide, waiting for the reviewer or in the history (`show`), to one
     kind (`kind`), and put oldest first (`order`). A request (`/proposal/{id}`) shows its note, entries,
     photos, the proposal's operations as the computer describes them, and, once decided, the
     outcome of each and the owner's comment. It says that proposals are applied or rejected
     on the computer; there are no buttons for it.
3. **Photos shows the photos waiting** in `pending/` and `review/`, the last changed first,
   below the buttons that send them. A photo opens whole in a new tab.
4. **Fresh on opening.** The data is loaded once when the page starts. Opening a review page
   or Photos, or coming back to a review page from another app, asks again for the queue,
   the requests and the photos, and draws the page again if they changed. Photos is not drawn
   again on coming back, so returning from the camera keeps the entry chosen.
5. **Back returns to the place left.** Each history entry of the page keeps how far it was
   scrolled, and Look up how many rows it had drawn; Back, the page's or the browser's,
   draws the page there again. A page opened anew starts at the top. Pages with buttons that
   send photos are not drawn again on coming back from the camera.
6. A photo an entry or a request lists that is no longer in the folders is left out, not
   shown broken.

## Consequences

- From the phone one can follow the review work and send what an entry asks for, at the
  shelves, without walking to the computer.
- A phone signed in reads the requests too: their notes, the reviewer's name and summary, the
  names of the configured notifiers. On the home network, to phones the owner signed in
  (ADR-0034), that is no more than the collection it already reads.
- Deciding a proposal still needs the computer. If that ever moves to the phone it needs its
  own decision: the check, a confirmation and what the phone may change.
- The phone's tab bar has three tabs; a fourth would be crowded on narrow phones.
