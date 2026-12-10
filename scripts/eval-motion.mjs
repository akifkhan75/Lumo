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
import { problemsWith, sessionKey, splitOf, wilson } from "./eval-lib.mjs";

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
    // Scenario x device: the protocol judges per device AND per scenario, never pooled (rule 3).
    byCell: group2(rows),
    misses: positives.filter((r) => !r.ok).length,
    abstained: rows.filter(
      (r) =>
        r.reason === "TOO_FEW_SAMPLES" || r.reason === "SAMPLING_TOO_COARSE",
    ).length,
  };
}

function group2(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = `${r.label} @ ${r.device}`;
    const g = m.get(k) ?? { n: 0, ok: 0, got: {}, expect: r.expect };
    g.n += 1;
    g.ok += r.ok ? 1 : 0;
    g.got[r.got] = (g.got[r.got] ?? 0) + 1;
    m.set(k, g);
  }
  return m;
}

const ci = (k, n) => {
  const w = wilson(k, n);
  return w
    ? `95% CI ${(100 * w.lo).toFixed(0)}-${(100 * w.hi).toFixed(0)}%`
    : "";
};
const pct = (a, n) => (n === 0 ? "n/a" : `${((100 * a) / n).toFixed(0)}%`);
const verdict = (n) => (n < MIN_N ? `NO CLAIM (n=${n} < ${MIN_N})` : `n=${n}`);

export function report(e, opts = {}) {
  const out = [];
  if (opts.split)
    out.push(
      `SET: ${opts.split} (${opts.split === "test" ? "held out: judge thresholds on this" : opts.split === "tune" ? "tuning set: NOT evidence, do not quote" : "everything: NOT evidence, tuning and test are mixed"})`,
    );
  out.push(
    `traces: ${e.total}   abstained (too few or too coarse samples): ${e.abstained}`,
  );
  // Rule 4: the misses and the false alarms come first, as counts, before any catch.
  out.push(
    `MISSED events it should have caught: ${e.misses} of ${e.detection.n}   ${ci(e.misses, e.detection.n)}   ${verdict(e.detection.n)}`,
  );
  out.push(
    `FALSE ALARMS on things it should ignore: ${e.falseAlarm.fired} of ${e.falseAlarm.n}   ${ci(e.falseAlarm.fired, e.falseAlarm.n)}   ${verdict(e.falseAlarm.n)}`,
  );
  out.push(
    `caught: ${e.detection.hit}/${e.detection.n} = ${pct(e.detection.hit, e.detection.n)}`,
  );
  for (const [title, m] of [
    ["by label", e.byLabel],
    ["by device", e.byDevice],
    ["by scenario and device (the cells a claim must hold in)", e.byCell],
  ]) {
    out.push("", title + ":");
    for (const [k, g] of [...m.entries()].sort())
      out.push(
        `  ${k.padEnd(40)} right ${g.ok}/${g.n}  ${verdict(g.n).padEnd(26)} got ${JSON.stringify(g.got)}`,
      );
  }
  return out.join("\n");
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith("--"));
  const opt = (n) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const split = opt("--split") ?? "test";
  if (!dir || !["tune", "test", "all"].includes(split)) {
    console.error(
      "usage: node scripts/eval-motion.mjs <folder of traces> [--split test|tune|all] [--json]\n  default is the HELD-OUT test set. tune is for adjusting thresholds; all is for a quick look and is not evidence.",
    );
    process.exit(2);
  }
  const require = createRequire(import.meta.url);
  const { detectMotion } = require("../packages/safety-domain/dist/index.js");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  if (files.length === 0) {
    console.error(`no .json traces in ${dir}`);
    process.exit(2);
  }
  const loaded = files.map((f) => {
    try {
      const t = JSON.parse(readFileSync(join(dir, f), "utf8"));
      t.__key = sessionKey(t, f);
      return { f, t };
    } catch {
      return { f, t: null };
    }
  });
  // A file that is not a usable trace must never be silently counted as a miss or a catch: refuse, and say where to look.
  const unusable = loaded.filter(({ t }) => problemsWith(t).length > 0);
  if (unusable.length) {
    console.error(
      `${unusable.length} of ${loaded.length} files are not usable traces (first: ${unusable[0].f}). Run: node scripts/eval-data-check.mjs ${dir}`,
    );
    process.exit(1);
  }
  const traces = loaded
    .map(({ t }) => t)
    .filter((t) => split === "all" || splitOf(t.__key) === split);
  if (traces.length === 0) {
    console.error(`no traces fall in the ${split} set yet`);
    process.exit(2);
  }
  const e = evaluate(traces, detectMotion);
  console.log(
    args.includes("--json")
      ? JSON.stringify(
          {
            split,
            ...e,
            byLabel: [...e.byLabel],
            byDevice: [...e.byDevice],
            byCell: [...e.byCell],
          },
          null,
          2,
        )
      : report(e, { split }),
  );
}
