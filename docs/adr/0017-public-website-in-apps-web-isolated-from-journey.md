# ADR-0017: The public website lives in `apps/web`, isolated from the journey surface

- **Status:** Accepted
- **Date:** 2026-12-11
- **Deciders:** Owner

## Context

[`WEB.md`](../engineering/WEB.md) scoped `apps/web` as the tokenised journey page
(`/j/:token`) and **only** that, listing a marketing site as deliberately out of scope —
because a public site is a second concern competing with mobile reliability, and because
the journey page's security depends on its exposed surface staying very small (T6).

Lumo now needs a public website: a landing page and waitlist for the pilot, and —
more importantly — a **trust & transparency page**, since the product's defining risk is a
false sense of security (T12) and marketing copy is where that risk is most public. The
owner chose to host the website **in `apps/web`** rather than a separate app.

## Decision

We will host the public website **inside `apps/web`**, alongside `/j/:token`, specified in
[`WEBSITE.md`](../specs/WEBSITE.md) (requirement PLAT-14), with hard isolation from the
journey surface:

- Marketing routes are static, with no access to journey tokens, the journey API, or any
  secret; no cookie is shared between marketing and `/j`.
- `/j` keeps `noindex`, no-referrer, no third-party scripts, and loads no analytics;
  marketing pages are indexable and self-contained.
- The waitlist store holds only email + a consent timestamp, separate from all safety data.
- Every page is checked against the prohibited-claims list before publish (a release gate).

This **supersedes** the "marketing site — out of scope" note in `WEB.md §Deliberately out
of scope for Phase 1`, which is updated to point here.

## Alternatives considered

| Option                                  | Why not                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------------- |
| A separate `apps/site` marketing app    | Cleaner isolation, but the owner preferred one web app; isolation is achievable in-app.  |
| Keep marketing out of scope entirely    | Leaves the pilot with no front door and the product with no public trust page.           |
| A hosted site builder / third-party CMS | Risks analytics and scripts bleeding onto the journey host; harder to gate copy honesty. |

## Consequences

**Good**

- One web app to deploy; the trust page ships alongside the product's own code and review.
- The honesty check and the journey isolation live in the same repo and CI.

**Bad / accepted cost**

- `apps/web` is no longer single-purpose; the isolation rules must be enforced by tests, or
  the T6 surface grows by accident. The spec makes those tests mandatory.

**Follow-on work**

- Build the pages per `WEBSITE.md`; add the isolation and prohibited-claim tests; keep the
  existing `/j/:token` tests green.
