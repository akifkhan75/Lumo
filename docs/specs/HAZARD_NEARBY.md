# Hazard reports near you (PREV-2)

> **Status: built 2026-12-08 (milestone 4.2): the server query, the client method and a list in the Community Hub. There are still no pins on the map. A report can now be made from the app ([`HAZARD_REPORT_FORM.md`](HAZARD_REPORT_FORM.md)).** Code: `HazardReportsService.nearby`, `GET /api/v1/hazard-reports/nearby`, pure geometry and the confidence label in `packages/safety-domain/src/hazard.ts`. Research: [`PHASE4_RESEARCH.md`](PHASE4_RESEARCH.md).

## The four-part contract

1. **Owner:** the API's hazard-reports module for the query; `@lumo/safety-domain` for the geometry and the label (so the device can use the same rules for pins later); the Community Hub for the list.
2. **Supported platform:** Android and iOS. The list **reads** the device's position (foreground, only while the screen is open) and **never asks on its own**: permission is requested only by a tap on "Use my position".
3. **Failure path:** no permission, blocked, no fix, or a failed watch each say so in words and **show nothing from the server** (the old "newest reports anywhere" is deliberately not a fallback: it is not what the person asked). A failed request says "Could not load reports." and offers a retry; a malformed response is "No reports", never a crash.
4. **Testable completion:** below.

## The behaviour

- `GET /api/v1/hazard-reports/nearby?lat&lng[&radiusM][&limit][&cursor]`, signed-in users only. **Radius** defaults to 2 km, **100 m to 10 km**; **limit** defaults to 50, **1 to 100**; anything out of range, an unknown parameter, a bad point or a bad cursor is a **400**.
- Only **live** reports (not expired) inside the **circle**: the database narrows by a bounding box (including across the antimeridian and at the poles) and the exact great-circle distance is checked afterwards, so a corner of the box is dropped.
- **Newest first**, ties broken by id, with an **opaque cursor** (`<reportedAt ms>_<id>`): no gaps, no repeats.
- Each report carries what a person needs to weigh it: **distance** (rounded to 10 m), **age** (minutes), its **source**, the **confirmation count**, `influencesRouting` (the server's decision), and a **confidence label**: `verified` (a verified partner or official feed), `confirmed` (several different people: the floor), or `unconfirmed` (fewer). **A label, never a score**: nothing in the response or the screen says an area is unsafe.
- **At most 500 reports in the box are examined.** If there were more, `truncated` is true and the screen says there are more than it can show: **it never implies it showed everything.** `nextCursor` is set when the page was full.
- The reporter's id is **never** returned, no free text is served, and a report **hidden by flags** is not served ([`HAZARD_MODERATION.md`](HAZARD_MODERATION.md)).

## The limits (the important part)

- **The reports are only as good as who reports** ([`PHASE4_RESEARCH.md`](PHASE4_RESEARCH.md) §2): few reports near you means nobody reported, not that nothing is wrong, and the screen says so. **Confirmations are not independent** (accounts are free, and a confirmer need not be near the place: KI-157), so `confirmed` means "three accounts said so", not "three people stood there". Treat it as an observation either way.
- **Free text and the people-behaviour types are gone** ([`HAZARD_MODERATION.md`](HAZARD_MODERATION.md), 4.1): no description is stored or served, and theft, harassment and aggression are neither creatable nor served. Old rows stay in the database, unserved.
- **The position is the device's, in the request**: the server sees the centre of every query. It is not stored by this endpoint, but it is in the request path and any access log (the log-privacy test covers the API's own logging; a proxy's logs are outside it).
- **No pins, no paging control, no radius control** in the app yet: it asks for the default 2 km once, when the first position arrives. "Only the newest reports are shown" is all it says when there is a next page.
- A radius over 10 km, and a hazard type filter, are not offered.

## Required tests (present)

Pure (100% branch): the distance against known values, the antimeridian the short way, the box containing the circle, the split across the antimeridian in both directions, the poles, every confidence label. Service unit: truncation at the cap and not at exactly the cap, clamping, a bad cursor, the query's shape, a future timestamp's age. **End to end (real Postgres):** inside versus outside the circle including a box corner; expired excluded; labels for confirmed and official; cursor paging with no gaps or repeats; the antimeridian from both sides; defaults; every out-of-range input refused; signed-in only; `nearby` is not read as an id. Mobile: the view asks for the person's own position and never the world list; it asks for permission only on a tap and shows nothing from the server without a position; distance, age and the label; km versus m; a truncated notice; a failure is not an empty list; a malformed response is not a crash.
