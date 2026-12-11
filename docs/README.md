# Lumo Documentation

> Written so a person — or an AI agent — arriving with no context can be productive in
> one read. Every claim is verified against the source.

```
Lumo — Your Light in the Dark.
```

## Start here

| Read                                                         | To                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| [**../CLAUDE.md**](../CLAUDE.md)                             | Get oriented fast — commands, conventions, the facts that cost an hour each     |
| [**product/PRD.md**](product/PRD.md)                         | Understand what Lumo is, for whom, and what "done" means. **The root document** |
| [**audit/FEATURES.md**](audit/FEATURES.md)                   | Know what is **real vs mock**. Non-negotiable before planning or demoing        |
| [**audit/KNOWN_ISSUES.md**](audit/KNOWN_ISSUES.md)           | See the verified gaps, prioritised                                              |
| [**engineering/DEVELOPMENT.md**](engineering/DEVELOPMENT.md) | Get it running                                                                  |

## Product

[PRD](product/PRD.md) · [Feature Catalog](product/FEATURE_CATALOG.md) ·
[Roadmap](product/ROADMAP.md) · [Monetisation](product/MONETIZATION.md) ·
[Metrics](product/METRICS.md)

## Specs — ★ safety-critical

★ [Safety State Machines](specs/SAFETY_STATE_MACHINES.md) ·
★ [Emergency Workflows](specs/EMERGENCY_WORKFLOWS.md) ·
★ [Delivery Ledger](specs/DELIVERY_LEDGER.md) ·
★ [AI Safety](specs/AI_SAFETY_SPEC.md) ·
★ [Region Profiles](specs/REGION_PROFILES.md) ·
[Escalation Policy](specs/ESCALATION_POLICY.md) ·
[Journey Guardian](specs/JOURNEY_GUARDIAN.md) · [Safety Check](specs/SAFETY_CHECK.md) ·
[Evidence Pipeline](specs/EVIDENCE_PIPELINE.md) · [Offline](specs/OFFLINE_ARCHITECTURE.md) ·
[Practice Mode](specs/PRACTICE_MODE.md) · [Offline SOS](specs/OFFLINE_SOS.md) ·
[Incident History](specs/INCIDENT_HISTORY.md) · [Emergency Profile](specs/EMERGENCY_PROFILE.md) _(design)_ ·
[Data Model](specs/DATA_MODEL.md) · [API Spec](specs/API_SPEC.md) ·
[Operator Console](specs/OPERATOR_CONSOLE.md) _(spec)_ · [Website](specs/WEBSITE.md) _(spec)_

## Design

★ [UX Spec](design/UX_SPEC.md) · ★ [Accessibility](design/ACCESSIBILITY.md) ·
[Design Tokens](design/DESIGN_TOKENS.md) · [Content & Voice](design/CONTENT_STYLE.md)

## Engineering

[Architecture](engineering/ARCHITECTURE.md) ·
★ [Platform Capability Matrix](engineering/PLATFORM_CAPABILITY_MATRIX.md) ·
★ [Threat Model](engineering/THREAT_MODEL.md) ·
★ [Test Matrix](engineering/TEST_MATRIX.md) ·
[Release Criteria](engineering/RELEASE_CRITERIA.md) · [SLO](engineering/SLO.md) ·
[Observability](engineering/OBSERVABILITY.md) · [Security](engineering/SECURITY.md) ·
[Privacy & Consent](engineering/PRIVACY_AND_CONSENT.md) ·
[API](engineering/API.md) · [Database](engineering/DATABASE.md) ·
[Mobile](engineering/MOBILE.md) · [Web](engineering/WEB.md) ·
[Development](engineering/DEVELOPMENT.md) · [Testing](engineering/TESTING.md) ·
[Deployment](engineering/DEPLOYMENT.md)

## Audit

[Requirements Audit](audit/REQUIREMENTS_AUDIT.md) ·
[Technical Audit](audit/TECHNICAL_AUDIT.md) · [Features](audit/FEATURES.md) ·
[Known Issues](audit/KNOWN_ISSUES.md) · ★ [Edge Cases](audit/EDGE_CASES.md) · [Phase 1 exit plan](audit/PHASE1_EXIT.md) · [External setup still to do](engineering/EXTERNAL_SETUP.md)

## Go to market

[Positioning](gtm/POSITIONING.md) · [Segments](gtm/SEGMENTS.md) ·
[Launch Plan](gtm/LAUNCH_PLAN.md) · [Competitive Analysis](gtm/COMPETITIVE_ANALYSIS.md) ·
[Branding](gtm/BRANDING.md)

## Process

[Contributing](CONTRIBUTING.md) · [Glossary](GLOSSARY.md) · [ADRs](adr/README.md) ·
[Archive](archive/) _(historical, contains claims that were never true)_

---

## The three things to know before touching anything

1. **The SOS screen still contacts nobody — and now says so.** It leads with
   "Nothing has been sent" and offers the phone dialler. No call, SMS, push or location
   upload exists (KI-3). It is also unreachable if the settings fetch fails (KI-27).
2. **Hazard reports have real coordinates, but there is no map and the device cannot
   read its own position.** Reports are listed, not pinned, and submitting one is
   unavailable rather than guessing a point (KI-2, ADR-0010).
3. **There is no refresh token.** The session survives a restart (the JWT is kept in the
   keystore), but a 7-day token still expires into a login screen (KI-4). Only an HTTP 401
   ends a session; a dropped connection does not.

The parts that _are_ real — sensor hooks, module boundaries, shared types, AI
fallbacks, test suites — are well built. The gap is that the response half of the
product was built as UI first.

## Keeping these honest

This repo once shipped an audit claiming Prisma migrations were tracked when
`prisma/migrations/` had never existed. That is the failure mode to avoid.

- Update the relevant doc **in the same PR** as the code
- When a mock becomes real, [`audit/FEATURES.md`](audit/FEATURES.md) changes **first**
- Verify before asserting: read the file, then write the sentence
- The `lumo-docs` skill runs the ID, link and format checks
