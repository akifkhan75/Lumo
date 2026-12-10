# Monetisation

> **The ability to ask for help is never behind a paywall.** An ethics position, and
> the engine of the network effect the map and contacts depend on.

## Tiers

### Lumo Free — forever

Manual SOS · all supported triggers · **3** trusted contacts · Journey Guardian ·
Safety Check · hazard map and reporting · fake call · Practice Mode · siren/strobe ·
offline fallback · emergency profile · incident history · essential resources.

Everything needed to get help is here. Monetise convenience, storage, coordination and
organisational features.

### Lumo Plus — individual

Unlimited contacts · extended journey and location history · route deviation alerts ·
advanced check-in customisation · cloud evidence retention (audio 30d, video 90d) ·
Integrity Report and incident export · proximity awareness and route insights ·
Support Navigator · wearable integrations.

### Lumo Family

Multiple members · shared circles · family journey coordination · a check-in dashboard
· configurable alerts.
**Constraint:** a family plan **never** grants silent tracking. The monitored person
always sees what is shared and can revoke it (T2). This is non-negotiable, including
for a paying parent.

### Lumo Business

Org management · employee safety sessions · configurable escalation · admin dashboard ·
incident reporting · audit logs · RBAC · integration APIs.
**Constraint:** an employer receives only what the agreed safety workflow requires —
never unrestricted personal location history. A university subscription does not give
administrators continuous visibility into students' private journeys.

### Lumo Professional Monitoring — future, Phase 6

Only where a real monitoring partner and response process exist. **A separate
operational product, not a more expensive subscription to the same notification
system.** Selling it without an operations centre behind it would be the most harmful
thing this product could do.

## Illustrative pricing — hypotheses to validate

| Plan       | US             | PK         | Note                                |
| ---------- | -------------- | ---------- | ----------------------------------- |
| Free       | $0             | PKR 0      | —                                   |
| Plus       | $4.99/mo       | PKR 299/mo | **Validate locally; never convert** |
| Family     | $9.99/mo       | PKR 599/mo |                                     |
| Business   | $5/employee/mo | PKR 399    | Likely needs a monthly minimum      |
| Monitoring | quote          | n/a        | Supported markets only              |

Business plans need a floor: onboarding, support, compliance and integration cost money
even at low seat counts.

## Unit economics — model before Phase 2 commits

```
cost per incident = Σ(channel attempts × channel unit cost × fan-out)
                  × (1 + false-positive rate)
```

The figure that decides the free tier's viability. US SMS is materially dearer than PK,
which is why the spend cap (PLAT-5) is an economic requirement, not only abuse control.

## Growth loop

1. User installs → 2. invites a trusted contact → 3. contact gets a **journey link** →
2. **experiences the product with no install** → 5. installs to build their own circle
   → 6. both use journeys.

Stronger than paid acquisition, and it is exactly what the install-free link (RES-11)
exists to enable.

## What is built (Phase 5, 2026-12-10)

**The rules, as code and tests; no way to pay.** `apps/api/src/entitlements`: the four plans and what each includes, the effective-plan rule, the contact-growth rule, a billing-provider interface with one implementation (`NoBillingProvider`: sells nothing), and a read-only `GET /api/v1/entitlements`.

- **Help is not a feature key.** The SOS, every trigger, the emergency screen, journeys, the hazard map, practice mode and the first 3 contacts are not in the list of things a plan can include, so no plan can omit them; a test pins it. A second test pins that no feature key or label is about tracking a person.
- **Free is the floor.** A missing, cancelled, unknown or lapsed subscription is Free. A billing problem can only remove convenience.
- **A plan limits growth, never what someone already has.** With enforcement on, a Free account may save up to 3 contacts; someone with more keeps all of them and is only refused for adding another. Nobody's contact is ever switched off because of a bill.
- **Enforcement is off** (`ENTITLEMENTS_ENFORCE=true` turns it on). Until then the limits are shown and nothing is refused.
- **The only gate wired is the contact list.** The other paid features (history, route deviation, evidence retention, export, proximity awareness, Support Navigator, circles, org admin) are named in the plan table, but **no code checks them yet**: the features either do not exist for a paying person to receive or are already free to everyone.
- **A plan reaches a person only by hand:** `pnpm --filter api plan:grant <email> <plan> [--days N] --reason "..."` (audited). There is no purchase, no webhook, no price in the code.
- **The spend cap (PLAT-5) is unchanged:** it already limits notifications per person, per channel and per day from the region profile, and applies to every plan. Plan-specific caps are not built; the dispatch path was deliberately not touched.
- **Not built:** a billing provider, prices, receipts, a paywall or plan screen in the app, family circles, organisation features, per-tenant caps, and any cost model (the unit-economics figure above is still unmodelled).
