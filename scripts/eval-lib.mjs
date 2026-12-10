/**
 * Pure helpers for the evaluation tooling (docs/specs/EVALUATION_PROTOCOL.md). No file or network access here, so every rule can be tested.
 */
import { createHash } from "node:crypto";

export const TARGET_PER_CELL = 30;
export const EXPECTS = ["fall", "impact", "none"];

/** 95% Wilson score interval for k of n. Honest for small n and for 0 or n out of n, where the plain "rate" is misleading. Returns null for n = 0. */
export function wilson(k, n, z = 1.96) {
  if (n <= 0) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

/**
 * Deterministic held-out split. The unit is the SESSION (one person, one sitting), not the file: ten traces from the same recording session share a phone, a hand and a floor, so putting some in
 * "tune" and some in "test" would leak. `session` if the trace has one, else its file name. ~70% tune, ~30% test, stable across runs and machines.
 */
export function splitOf(key) {
  const h = createHash("sha256").update(String(key)).digest();
  return h.readUInt32BE(0) % 10 < 7 ? "tune" : "test";
}

/** Median gap between samples, in ms, and the delivered rate in Hz. */
export function sampling(samples) {
  const gaps = [];
  for (let i = 1; i < samples.length; i++)
    gaps.push(samples[i].t - samples[i - 1].t);
  if (gaps.length === 0) return { medianGapMs: null, hz: null };
  gaps.sort((a, b) => a - b);
  const m = gaps[Math.floor(gaps.length / 2)];
  return { medianGapMs: m, hz: m > 0 ? Math.round(1000 / m) : null };
}

/** Everything wrong with one trace, as plain sentences. Empty means usable. */
export function problemsWith(t) {
  const out = [];
  if (!t || typeof t !== "object") return ["not an object"];
  if (typeof t.label !== "string" || !t.label.trim())
    out.push("no label (the scenario name)");
  if (!EXPECTS.includes(t.expect))
    out.push(`expect must be one of ${EXPECTS.join(", ")}`);
  if (typeof t.device !== "string" || !t.device.trim()) out.push("no device");
  if (!Array.isArray(t.samples) || t.samples.length === 0)
    return [...out, "no samples"];
  let prev = -Infinity;
  for (let i = 0; i < t.samples.length; i++) {
    const s = t.samples[i];
    if (
      ![s?.t, s?.x, s?.y, s?.z].every(
        (v) => typeof v === "number" && Number.isFinite(v),
      )
    ) {
      out.push(`sample ${i} is not numeric t, x, y, z`);
      break;
    }
    if (s.t <= prev) {
      out.push(
        `sample ${i} is not later than the one before (time must increase)`,
      );
      break;
    }
    prev = s.t;
  }
  if (out.length === 0) {
    const { hz } = sampling(t.samples);
    const seconds = (t.samples[t.samples.length - 1].t - t.samples[0].t) / 1000;
    if (hz !== null && hz < 20)
      out.push(
        `delivered rate is ${hz} Hz, too coarse for the detector (it needs about 20 Hz or more)`,
      );
    if (seconds < 3) out.push(`only ${seconds.toFixed(1)} s long`);
  }
  return out;
}

/** The same trace content twice (a copied file) would double-count. A hash of the samples finds it. */
export const contentHash = (t) =>
  createHash("sha256")
    .update(JSON.stringify(t.samples ?? []))
    .digest("hex")
    .slice(0, 16);

/** Scenario x device cells: how many traces each has, against the target, and what is still to record. */
export function coverage(traces, target = TARGET_PER_CELL) {
  const cells = new Map();
  for (const t of traces) {
    const key = `${t.label}\u0000${t.device ?? "unknown"}`;
    cells.set(key, (cells.get(key) ?? 0) + 1);
  }
  return [...cells.entries()]
    .map(([k, n]) => {
      const [label, device] = k.split("\u0000");
      return { label, device, n, stillNeeded: Math.max(0, target - n) };
    })
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label) || a.device.localeCompare(b.device),
    );
}

/**
 * The split unit for one trace. An explicit `session` wins. The phone recorder does not write one, so its files (which carry `device` and `recordedAt`) are grouped as ONE DEVICE ON ONE DAY: traces recorded
 * back to back on the same phone share a hand, a pocket and a floor, so they must land on the same side of the split. If neither is available it falls back to the file name, which can leak: the data-check says so.
 */
export function sessionKey(trace, fileName) {
  if (trace && typeof trace.session === "string" && trace.session)
    return trace.session;
  if (
    trace &&
    typeof trace.device === "string" &&
    typeof trace.recordedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}/.test(trace.recordedAt)
  )
    return `${trace.device}|${trace.recordedAt.slice(0, 10)}`;
  return fileName;
}
