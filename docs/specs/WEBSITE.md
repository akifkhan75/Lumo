# Public Website (PLAT-14)

> **Status: spec, not built.** `apps/web` still serves only the tokenised journey page
> (`/j/:token`). This document scopes a public site — landing, trust & transparency,
> privacy, support, and a waitlist — **inside the same `apps/web`**, kept strictly
> isolated from the journey surface. Phase 5.
> ADR: [0017](../adr/0017-public-website-in-apps-web-isolated-from-journey.md).

## Why

Two needs, neither met today:

1. **The growth loop and the pilot** need a landing page and a waitlist. The install-free
   journey link (RES-11) already lets a contact experience the product; the website is the
   front door for everyone else, and the pilot recruitment surface named in
   [`LAUNCH_PLAN.md`](../gtm/LAUNCH_PLAN.md).
2. **The product's ethics** need a **trust & transparency page**. Lumo's defining risk is a
   false sense of security (T12); the most public place that risk lives is marketing copy.
   A trust page that states plainly what Lumo does **and does not** do is a safety feature,
   not a marketing nicety.

The site root today renders only the word "Lumo" (`apps/web/app/page.tsx`).

## The four-part contract

- **Owner:** `apps/web` (Next.js), the same app as the journey page, with marketing routes
  held separate from `/j`.
- **Supported surface:** any modern browser, indexable (unlike `/j`, which is `noindex`).
  Must be usable on a low-end mobile browser.
- **Failure path:** stated below; the governing rule is that marketing being down **never**
  affects `/j/:token`, and the waitlist never shows a false success.
- **Testable completion:** the journey page still refuses the forbidden data (existing
  tests unchanged); no marketing route can reach a journey token, the journey API, or a
  secret; the waitlist stores only email + consent; and the copy carries no prohibited
  claim (a string check in CI).

## Pages (v1)

| Page                 | Holds                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------- |
| Landing (`/`)        | What Lumo is, the three advantages, a call to the waitlist. No unbuilt claim.               |
| Trust & transparency | What Lumo **does**, what it **does not** do, the honest limits, "help is never paywalled".  |
| Privacy              | What data is collected, where it lives, retention, how to delete, who can see a share (T2). |
| Support / help       | How to get help, how to report a problem, the limits of the product in an emergency.        |
| Waitlist             | Email + **explicit consent** only. No name, no phone, no location. One honest confirmation. |

## The honesty rule, applied to marketing

The site may claim only what [`FEATURES.md`](../audit/FEATURES.md) marks **real**. Before
publish, every page is checked against the prohibited-claims list (mirrors
[`safety-spec`](../../.claude/skills/safety-spec/SKILL.md) and PRD §5):

- ❌ "Police alerted" / "emergency services notified" — no signed dispatch integration exists.
- ❌ Silent / continuous background listening — not possible on iOS; not done on Android.
- ❌ Any accuracy / detection / false-alarm figure — none is measured yet (KI-151).
- ❌ "Evidence cannot be deleted" / "court-admissible" / "legally admissible".
- ❌ "Works offline" unqualified — an offline phone cannot deliver a remote alert.
- ❌ "Tracks" / "monitors" anyone — Lumo has no silent-tracking feature (T2), and the
  website must not imply one even as a selling point.
- ✅ Allowed: the journey link with no install, the one-tap SOS that opens the dialler and
  the ledger, hands-free triggers that **may** fire, practice mode — each as it actually is.

A trust page that over-promises is the T12 risk in its most public form, so this check is a
release gate, not a style note.

## Isolation from the journey surface (T6)

The journey page's security rests on the exposed surface staying tiny ([WEB.md](../engineering/WEB.md)).
Adding marketing to the same app must not grow it:

- Marketing routes are **static** (no server data fetch) and have **no access** to journey
  tokens, the journey API (`/api/v1/j/*`), or any API secret. The journey page keeps its
  server-only token handling untouched.
- **No shared cookies.** The journey PIN cookie stays scoped to the `/j` path; marketing
  sets no cookie that `/j` can read, and `/j` sets none a marketing page can read.
- **Separate CSP and headers.** `/j` keeps `noindex`, no-referrer, no third-party scripts,
  no analytics that could receive coordinates. Marketing pages are indexable and may carry
  privacy-respecting analytics, but **no analytics script loads on `/j`**.
- **The waitlist store holds no safety data** — email + a consent timestamp, nothing else,
  in a store separate from any incident, journey, contact or location data. A waitlist
  breach exposes a mailing list, not a safety record.
- Render paths are independent: a marketing page error or outage returns its own error and
  never touches `/j/:token` rendering.

## Failure paths

- **Waitlist submit fails:** an honest error ("couldn't add you, try again"), never a false
  "you're in". A duplicate email is accepted idempotently without revealing prior signup.
- **Marketing down:** `/j/:token` is unaffected (separate render paths).
- **Analytics / third-party down:** no marketing page blocks on it; `/j` never loaded it.

## Required tests (for the build, not this spec)

- Existing `/j/:token` tests are unchanged and still pass (no medical/evidence data; expired
  and revoked tokens refused; enumeration infeasible).
- No marketing route resolves a journey token, calls `/api/v1/j/*`, or reads an API secret.
- The waitlist endpoint stores only email + consent; rejects anything else; is idempotent.
- `/j` responses carry `noindex` and load no analytics script; marketing pages are indexable.
- A copy check fails the build on any prohibited-claim string in the site content.

## Not in scope (v1)

Pricing page (no prices are decided; MONETIZATION pricing is illustrative), blog, account
portal, organisation dashboards (that is the admin console, PLAT-13, and the Business tier),
localisation of marketing copy (PLAT-11), and anything that collects PII beyond a waitlist
email.
