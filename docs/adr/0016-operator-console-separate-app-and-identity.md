# ADR-0016: Operator console is a separate app with its own identity

- **Status:** Accepted
- **Date:** 2026-12-11
- **Deciders:** Owner

## Context

Every operational action in Lumo is a CLI script run by someone holding the database URL:
`flag:set`, `ops:report`, `hazards:review`, `plan:grant`, `places:import`,
`evidence:purge`. There is **no operator identity** — the only account type is the
end-user `User`, whose JWT is minted at signup. The hazard review queue has no runner at
all, so hidden reports sit unseen ([KI-158](../audit/KNOWN_ISSUES.md)).

[ADR-0001](0001-turborepo-monorepo.md) named "a third app (an admin console, a responder
app)" as the event that would justify revisiting the monorepo structure. That event is
now here. The question is where admin lives and how operators authenticate.

## Decision

We will build the operator console as a **new `apps/admin`** frontend with its **own
operator identity**, separate from end-user accounts, specified in
[`OPERATOR_CONSOLE.md`](../specs/OPERATOR_CONSOLE.md) (requirement PLAT-13).

- Operators are a new `OperatorAccount` model, created out-of-band, with password + TOTP,
  roles (`viewer` / `reviewer` / `operator` / `owner`), and a **distinct JWT audience** so
  a user token can never reach an admin route and vice versa.
- Operator routes live in `apps/api` under `/api/v1/admin/*` behind an `OperatorAuthGuard`,
  reusing the existing domain logic and `AuditLog`.
- `apps/admin` deploys **separately** from the public API and the journey host, behind an
  edge allowlist/SSO, not internet-open by default.
- Build identity first; the first functional screen is hazard review over the already-built
  `review.ts` engine.

## Alternatives considered

| Option                                             | Why not                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Add admin routes to `apps/web` (journey host)      | Mixes a privileged console with the deliberately tiny tokenised journey surface (T6).       |
| Reuse `User` accounts with an `isAdmin` flag       | One compromised or coerced user token then reaches destructive actions; no role separation. |
| Keep everything as CLI, build only read-only views | Leaves KI-158 open (no runner) and the destructive actions unaudited by actor.              |

## Consequences

**Good**

- A compromised journey or marketing host cannot reach the admin surface.
- Least privilege: a reviewer can act without database access; no shared blast radius.
- Every mutating action is audited by operator identity, not anonymously.

**Bad / accepted cost**

- A third app to build, test and deploy, plus an operator-auth stack (TOTP, recovery).
- Operator onboarding is manual by design (no self-signup).

**Follow-on work**

- `apps/admin` scaffold, `OperatorAccount` + `operator:add`, `OperatorAuthGuard`, then the
  hazard-review screen; later slices per the spec. The destructive actions (`evidence:purge`)
  stay CLI/dual-control.
