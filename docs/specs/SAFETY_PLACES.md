# Safety Places (PREV-4)

> Phase 4, milestone 4.4. **Server only.** There is no screen yet, and Lumo ships **no place data**.

## Why

A person who needs somewhere to go wants to know what is near and who says it is real. A map of "safe places" invented by an app is worse than no map: it implies a promise nobody can keep. PREV-4 asks for an explicit
**verification tier** on every place, always visible. This milestone is the honest part of that: the tier and its source travel with every row, and nothing says "safe".

## The behaviour

1. **Four tiers, said in words:** `official` ("Listed by an official source"), `partner` ("Verified by a Lumo partner"), `community` ("Added by the community"), `unverified` ("Not verified"). The tier is about **who vouches for the entry**, never about how safe the place is.
2. **Read-only API:** `GET /api/v1/safety-places/nearby?lat&lng[&radiusM][&kind][&tier][&limit]` (signed in). Radius 100 m to 10 km (default 2 km), up to 50 places, `kind` one of police, hospital, pharmacy, shelter, other.
3. **Nearest first, never by tier.** Sorting by tier would quietly tell people the first row is the one to trust. A person may filter to a tier they trust; the default shows every tier, each labelled.
4. **Every row carries** its name, kind (and words for it), position, distance (rounded to 10 m), tier (and words), `verifiedAt` and `source`. **Every list carries a disclaimer:** listed places may be closed, moved or unable to help; Lumo has not checked that any is open or safe; in an emergency call the local emergency number.
5. **Entries arrive only through `pnpm --filter api places:import <file.json>`**, an all-or-nothing import: if any entry is invalid, nothing is written and every problem is listed. `official` and `partner` entries **must** carry a `verifiedAt` date, and every entry must name a `source`. Each import writes an AuditLog entry. There is **no route to add, change or remove a place**, so no app user can add one.

## The limits (the important part)

- **There is no data.** The table is empty until someone imports a file from a source they can name. Lumo does not scrape, guess or invent places.
- **A tier is a claim by whoever imported the file.** The server cannot check that an "official" entry is official: it checks that a source and a date were given. A wrong import is wrong with an authoritative label on it.
- **No expiry, no freshness check.** A place that closed last year stays listed until someone removes it by hand (there is no removal tool either). `verifiedAt` shows how old the claim is; nothing hides an old one.
- **No community submissions.** The `community` tier exists for an import of community-sourced data, not for a form in the app: a form would be an abuse vector with no reviewer (KI-158).
- **No opening hours, no phone numbers, no routes.** Nothing says a place is open, and nothing opens a dialler.
- **No screen.** The app does not call this endpoint yet.
- **Nothing here is legal advice.** Listing a place as "official" or "partner" may carry liability that needs counsel (PHASE4_RESEARCH §5).

## Failure paths

Offline or a 5xx: the app (when it has one) must say "places can't be shown" and never an empty list that reads as "nothing near you". An empty result from the server means none are in the table within the radius, not that none exist. A malformed query is a 400 naming the parameter.

## Required tests (present)

Unit: every tier and kind has words; official and partner need `verifiedAt`; a source is always required; each bad field is named; the disclaimer never says a place is safe. End to end: signed-in only; nearest first and not by tier; tier, tier words, source, `verifiedAt` and the disclaimer on every row; the radius, kind and tier filters; bad input and unknown parameters refused; no write route exists.
