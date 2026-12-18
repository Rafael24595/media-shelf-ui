# ADR-0042: Reading an unreadable request

- **Status:** Accepted
- **Date:** 2026-12-18
- **Follows:** ADR-0008 (requests), ADR-0013 (proposals)

## Context

A request file that is not valid JSON, or whose values are not of their type, shows on
Proposals as "Invalid file" with the decoder's message, and nothing else: to see what is wrong
the owner opens the file by hand. A reviewer once wrote `evidence` as a single string instead
of a list, and the whole request, a good proposal, could not be read.

## Decision

- **`evidence` is read leniently:** a single string is read as a list of one. It is only
  shown to the owner, so a slip of form there loses nothing; every other field stays strict,
  as a wrong type in what decides the writes must not be guessed at.
- **An unreadable request can be read as it is:** its card has **View file**, which shows the
  file read only, its lines numbered, and the line where reading it failed marked and brought
  into view when the decoder says where (syntax errors and values of the wrong type do). The
  line is also named after the message.
- `GET /api/requests/{id}/file` answers the file as it is (`{"text": …}`); the computer's
  only, as the rest of the requests. Nothing changes the file from the interface: fixing a
  reviewer's file by hand is easy to get wrong, and the request can be retried or deleted.

## Consequences

- A broken request is understood without leaving the interface.
- A reviewer writing `evidence` as one string no longer costs a proposal.
