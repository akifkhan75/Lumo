# Operator Console (PLAT-13)

> **Status: first slice built (identity + hazard review); later slices pending.** The operator
> identity (`OperatorAccount`, TOTP, roles, a distinct JWT audience), the audited `/api/v1/admin/*`
> surface, the `apps/admin` console and the hazard-review screen exist and are tested, and were
> driven end to end on a local stack (sign in with password + TOTP → restore a hidden report). The
> kill-switch, ops, plan-grant and places screens are not built; `evidence:purge` stays CLI.
> Nothing is deployed (KI-170). Phase 4. ADR: [0016](../adr/0016-operator-console-separate-app-and-identity.md).

## Why

A safety product needs to pause a misfiring trigger, review a hidden hazard report,
grant a pilot tester a plan, and delete evidence past its retention window. All of that
exists today only as scripts:

| Script           | What it does                                 | Becomes                      |
| ---------------- | -------------------------------------------- | ---------------------------- |
| `hazards:review` | Queue / restore / remove / digest            | **First screen** (KI-158)    |
| `flag:set`       | Kill switch & staged rollout (PLAT-6)        | Screen (later)               |
| `ops:report`     | Delivery / acknowledgement / cost aggregates | Read-only dashboard (later)  |
| `plan:grant`     | Grant or revoke a plan (PLAT-10)             | Screen (later)               |
| `places:import`  | Import safety places (PREV-4)                | Screen (later)               |
| `evidence:purge` | Retention deletion (PRO-5)                   | **Stays CLI / dual-control** |

A shell with the database URL is not a durable, least-privilege, audited control: there
is no record of who did what, no role boundary, and no way to let a reviewer act without
also being able to drop a table. The queue in particular has no runner at all — nobody is
assigned to run `hazards:review`, so hidden reports sit unseen ([KI-158](../audit/KNOWN_ISSUES.md)).

## The four-part contract

- **Owner:** a new `apps/admin` frontend and an operator-authenticated API surface
  (`/api/v1/admin/*`) in `apps/api`. Not the mobile app, not the public web app.
- **Supported surface:** a desktop browser on an operator's machine. Not a public page;
  not reachable by an end-user token. No mobile target.
- **Failure path:** stated per action below; the governing rule is that **an action that
  cannot be written to the audit log does not happen** (no unaudited mutation), and the
  console can never do anything the CLI could not already do more carefully.
- **Testable completion:** each operator action has a role that may perform it, a role
  that is refused (403), and an `AuditLog` row that proves it ran — all asserted in tests.

## Operator identity — built first, before any screen

Operators are **not** `User` rows. A new model:

```
OperatorAccount { id, email, passwordHash, totpSecret, role, disabledAt, createdAt }
```

- **Created out-of-band only** — a seed/CLI command (`operator:add`), never self-signup,
  never over HTTP. The first `owner` is created by whoever holds the database.
- **Password + required second factor (TOTP).** No operator session without the second
  factor. Short-lived sessions; re-auth for the most sensitive actions.
- **A distinct JWT audience** (`aud: "operator"`), verified by an `OperatorAuthGuard` that
  is separate from `JwtAuthGuard`. A user token presented to `/api/v1/admin/*` is **401**;
  an operator token presented to a user route is **401**. Neither guard accepts the
  other's audience — a test pins both directions.
- **Roles, least privilege:**
  | Role       | May                                                               |
  | ---------- | ----------------------------------------------------------------- |
  | `viewer`   | Read-only dashboards (queue depth, delivery, flags, counts)       |
  | `reviewer` | `viewer` + restore / remove a hidden hazard report                |
  | `operator` | `reviewer` + set flags, grant / revoke plans, import places       |
  | `owner`    | `operator` + manage operator accounts (add, disable, change role) |
- A `disabledAt` operator is refused at the guard, mid-session included.

## Every action is audited

Reuse the existing `AuditLog` model. Every mutating admin action writes
`{ actorId: <operator id>, action, subjectType, subjectId, metadata }` in the **same
transaction** as the change. The actor is the operator, never null (unlike the current
script rows, which have no actor). If the audit write fails, the transaction rolls back
and the action is refused.

## First functional slice — hazard review (closes KI-158)

A screen over the **already-built, tested** engine
[`apps/api/src/hazard-reports/review.ts`](../../apps/api/src/hazard-reports/review.ts)
(`buildQueue`, `decide`, `digest`) — no new domain logic, only a new transport:

- `GET /api/v1/admin/hazard-review/queue` (`reviewer`) → `buildQueue`: type, ~110 m
  position, age, flags by reason, confirmations, brigading hint. **Never the reporter.**
- `POST /api/v1/admin/hazard-review/:id/restore` and `/remove` (`reviewer`) → `decide`,
  with the operator as the named reviewer and the AuditLog entry it already writes.
- `GET /api/v1/admin/hazard-review/digest` (`viewer`) → `digest`: waiting / overdue counts
  so the console shows a badge, and a scheduled job can still alert when nobody is looking.

**Completion condition:** given three flags hide a report, when a `reviewer` restores it
in the console, then it is visible again, three more flags do not re-hide it, and an
`AuditLog` row names the operator — the same guarantees the engine's e2e tests already
assert, now reached through the operator guard.

## Later slices (priority order, each its own milestone)

1. **Kill switch / flags** — a screen over `flag:set` (PLAT-6). Pausing a trigger is the
   action most likely to be needed in a hurry, so it comes before the rest.
2. **Delivery / ops dashboard** — read-only over `ops:report` (PLAT-8). No coordinates.
3. **Plan grants** — over `plan:grant` (PLAT-10), `operator` role, with re-auth.
4. **Safety places import** — over `places:import` (PREV-4), with the all-or-nothing
   validation preserved.

## The limits — what NEVER becomes a web action (invariants)

1. **No admin action can disable the manual SOS or any emergency control.** The kill-switch
   registry already forbids those keys (`apps/api/src/flags/registry.ts`); the flags screen
   exposes only that registry, so the console inherits the guarantee. A test re-pins it.
2. **No operator reads a user's live location, medical data, or evidence plaintext.**
   Evidence stays owner-only (PRO-4): the console sees metadata and counts, never a chunk.
   There is no admin route that returns a position, a blood type, or a contact's number.
3. **The most destructive actions stay CLI or dual-control.** `evidence:purge` (irreversible
   deletion) is **not** a one-click web button; it stays a script, or requires two operators.
4. **No operator impersonates a user.** There is no "log in as" and no user-token minting
   from the admin surface.
5. **No bulk export of user data.** The console answers one subject at a time, audited.

## Failure paths

- **Operator offline / API down:** the console shows the error; no optimistic success.
- **TOTP device lost:** recovery is out-of-band (another `owner` disables and re-adds the
  account); there is no self-service reset over HTTP.
- **Provider down** (for a dashboard that reads delivery data): the dashboard says the data
  is stale, with its age; it never shows a blank that reads as "all healthy".
- **Audit write fails:** the whole action fails (see above).
- **Operator console unreachable:** end-user safety is unaffected — the SOS path, triggers
  and delivery never depend on the admin surface being up.

## Housing & deployment

- **New `apps/admin`** (Next.js), added to the Turbo build order after the packages.
- Deployed **separately from the public API host and the journey host**, and **not
  internet-open by default**: behind an allowlist or SSO at the edge, so the login page
  itself is not public. A compromised marketing or journey host cannot reach it.
- Operator routes live in `apps/api` under `/api/v1/admin/*` behind `OperatorAuthGuard`,
  so the domain logic (and `AuditLog`) stays in one place; only the guard and transport
  are new.

## Threats (see [THREAT_MODEL](../engineering/THREAT_MODEL.md))

- **T13 — compromised operator console:** mitigated by separate identity + TOTP, distinct
  JWT audience, least-privilege roles, edge allowlist, full audit, and the invariant that
  no admin action can disable SOS or read evidence.
- **T14 — operator over-reach into user data:** mitigated by the limits above — no live
  location, medical, evidence plaintext, impersonation, or bulk export; one subject at a
  time, audited.

## Required tests (for the build, not this spec)

- A user JWT is refused at `/api/v1/admin/*` (401); an operator JWT is refused at a user
  route (401) — both directions.
- Each role's allowed and denied routes (`viewer` cannot restore; `reviewer` cannot grant
  a plan; only `owner` manages operators).
- Every mutating admin action writes exactly one `AuditLog` row naming the operator; a
  forced audit-write failure rolls the action back.
- A `disabledAt` operator is refused mid-session.
- The emergency-control invariant: the flags screen cannot name a key that disables SOS
  (re-pins the registry test from the admin surface).
- Hazard review through the console gives the same result as the engine's e2e tests.

## Not in scope

Organisation / employer portals (that is the Business tier, a separate PRD line and a
different trust boundary — an employer is not an operator). End-user self-service account
management. Any analytics that could receive coordinates.
