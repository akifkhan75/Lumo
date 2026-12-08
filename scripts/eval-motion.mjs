#!/usr/bin/env node
/**
 * Evaluation harness for the crash and fall sequence detector (docs/specs/EVALUATION_PROTOCOL.md, PHASE3_RESEARCH 3.3).
 *
 *   node scripts/eval-motion.mjs <folder of *.json traces>
 *
 * Each trace: { "label": "phone_drop", "expect": "none" | "fall" | "impact", "device": "iphone-x", "samples": [{ "t": ms, "x": g, "y": g, "z": g }, ...] }
 * Runs the REAL detector (packages/safety-domain, built) and prints, per label and per device, what it did against what was expected.
 *
 * It prints counts and rates and REFUSES TO IMPLY A CLAIM from a small sample: a group with fewer than MIN_N traces is marked "NO CLAIM". These are the only numbers
 * allowed in a doc, and only with their n. The data folder is never committed (eval-data/ is gitignored) and nothing here uploads anything.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MIN_N = 30;

export function evaluate(traces, detectMotion) {
  const rows = traces.map((t) => {
    const r = detectMotion(t.samples);
    const got = r.candidate ? r.candidate.kind : "none";
    return {
      label: t.label,
      device: t.device ?? "unknown",
      expect: t.expect,
      got,
      reason: r.reason,
      ok: got === t.expect,
    };
  });
  const group = (key) => {
    const m = new Map();
    for (const r of rows) {
      const g = m.get(r[key]) ?? { n: 0, ok: 0, got: {}, reasons: {} };
      g.n += 1;
      g.ok += r.ok ? 1 : 0;
      g.got[r.got] = (g.got[r.got] ?? 0) + 1;
      g.reasons[r.reason] = (g.reasons[r.reason] ?? 0) + 1;
      g.expect = r.expect;
      m.set(r[key], g);
    }
    return m;
  };
  const positives = rows.filter((r) => r.expect !== "none");
  const negatives = rows.filter((r) => r.expect === "none");
  return {
    total: rows.length,
    byLabel: group("label"),
    byDevice: group("device"),
    // Of traces that SHOULD raise a candidate, how many raised the right one; of traces that should NOT, how many raised any.
    detection: {
      n: positives.length,
      hit: positives.filter((r) => r.ok).length,
    },
    falseAlarm: {
      n: negatives.length,
      fired: negatives.filter((r) => r.got !== "none").length,
    },
    abstained: rows.filter(
      (r) =>
        r.reason === "TOO_FEW_SAMPLES" || r.reason === "SAMPLING_TOO_COARSE",
    ).length,
  };
}

const pct = (a, n) => (n === 0 ? "n/a" : `${((100 * a) / n).toFixed(0)}%`);
const verdict = (n) => (n < MIN_N ? `NO CLAIM (n=${n} < ${MIN_N})` : `n=${n}`);

export function report(e) {
  const out = [];
  out.push(
    `traces: ${e.total}   abstained (too few or too coarse samples): ${e.abstained}`,
  );
  out.push(
    `detection of events it should catch: ${e.detection.hit}/${e.detection.n} = ${pct(e.detection.hit, e.detection.n)}   ${verdict(e.detection.n)}`,
  );
  out.push(
    `false alarms on things it should ignore: ${e.falseAlarm.fired}/${e.falseAlarm.n} = ${pct(e.falseAlarm.fired, e.falseAlarm.n)}   ${verdict(e.falseAlarm.n)}`,
  );
  for (const [title, m] of [
    ["by label", e.byLabel],
    ["by device", e.byDevice],
  ]) {
    out.push("", title + ":");
    for (const [k, g] of [...m.entries()].sort())
      out.push(
        `  ${k.padEnd(24)} right ${g.ok}/${g.n}  ${verdict(g.n).padEnd(26)} got ${JSON.stringify(g.got)}`,
      );
  }
  return out.join("\n");
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: node scripts/eval-motion.mjs <folder of traces>");
    process.exit(2);
  }
  const require = createRequire(import.meta.url);
  const { detectMotion } = require("../packages/safety-domain/dist/index.js");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  if (files.length === 0) {
    console.error(`no .json traces in ${dir}`);
    process.exit(2);
  }
  const traces = files.map((f) =>
    JSON.parse(readFileSync(join(dir, f), "utf8")),
  );
  console.log(report(evaluate(traces, detectMotion)));
}
