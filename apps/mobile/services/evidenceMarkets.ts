/**
 * Where evidence capture may run. EMPTY on purpose: a market is added here only when its profile carries `recordingConsentConfirmed` AND `legalReviewApproved` (docs/specs/RECORDING_CONSENT.md), which are both
 * false for PK and US today, and the server's `evidence_capture` flag is on. Until counsel answers, this returns false for everywhere, so the recorder cannot start for anyone.
 * Mirrors `@lumo/region-profiles` by hand because the app does not bundle the profiles; a test pins that the list is empty until someone changes it on purpose.
 */
export const CAPTURE_CLEARED_MARKETS: readonly string[] = [];
export const marketCleared = (country: string | null | undefined): boolean => Boolean(country) && CAPTURE_CLEARED_MARKETS.includes(String(country).toUpperCase());
