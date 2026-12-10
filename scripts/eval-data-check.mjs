#!/usr/bin/env node
/**
 * Check a folder of recorded motion traces BEFORE evaluating (docs/specs/EVALUATION_PROTOCOL.md).
 *
 *   node scripts/eval-data-check.mjs eval-data/motion [--target 30]
 *
 * Reports every unusable file and why, repeated content, the sampling rate each device really delivered, how the traces fall into the tune and test sets, and a scenario x device table of what is still to record.
 * Exit code 1 if any file is unusable, so a bad batch is caught on the day, not at the end. It reads files only; nothing is uploaded and the folder is never committed (eval-data/ is gitignored).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TARGET_PER_CELL,
  contentHash,
  coverage,
  problemsWith,
  sampling,
  sessionKey,
  splitOf,
} from "./eval-lib.mjs";

export function check(files, target = TARGET_PER_CELL) {
  const bad = [];
  const usable = [];
  const seen = new Map();
  const dupes = [];
  for (const { name, json, parseError } of files) {
    if (parseError) {
      bad.push({ name, problems: [`not valid JSON (${parseError})`] });
      continue;
    }
    const problems = problemsWith(json);
    if (problems.length) {
      bad.push({ name, problems });
      continue;
    }
    const h = contentHash(json);
    if (seen.has(h)) {
      dupes.push({ name, sameAs: seen.get(h) });
      continue;
    }
    seen.set(h, name);
    usable.push({ name, ...json });
  }
  const rates = {};
  for (const t of usable) (rates[t.device] ??= []).push(sampling(t.samples).hz);
  const rateSummary = Object.fromEntries(
    Object.entries(rates).map(([d, hs]) => {
      const v = hs.filter((x) => x !== null).sort((a, b) => a - b);
      return [
        d,
        {
          traces: hs.length,
          minHz: v[0] ?? null,
          medianHz: v[Math.floor(v.length / 2)] ?? null,
        },
      ];
    }),
  );
  const sets = { tune: 0, test: 0 };
  const sessions = new Set();
  let unsessioned = 0;
  for (const t of usable) {
    const k = sessionKey(t, t.name);
    sessions.add(k);
    if (k === t.name) unsessioned++;
    sets[splitOf(k)]++;
  }
  return {
    total: files.length,
    usable: usable.length,
    bad,
    dupes,
    rateSummary,
    sets,
    sessions: sessions.size,
    unsessioned,
    cells: coverage(usable, target),
    target,
  };
}

export function format(r) {
  const o = [
    `files: ${r.total}   usable: ${r.usable}   unusable: ${r.bad.length}   repeated content: ${r.dupes.length}`,
  ];
  for (const b of r.bad)
    o.push(`  UNUSABLE ${b.name}: ${b.problems.join("; ")}`);
  for (const d of r.dupes)
    o.push(`  REPEAT ${d.name} has the same samples as ${d.sameAs} (left out)`);
  o.push(
    "",
    "delivered sampling rate per device (record what the phone really gave):",
  );
  for (const [d, v] of Object.entries(r.rateSummary))
    o.push(
      `  ${d.padEnd(20)} ${v.traces} traces, median ${v.medianHz} Hz, lowest ${v.minHz} Hz`,
    );
  o.push(
    "",
    `tune / test split (by session): ${r.sets.tune} / ${r.sets.test} across ${r.sessions} session${r.sessions === 1 ? "" : "s"}   (judge on test only)`,
  );
  if (r.unsessioned)
    o.push(
      `  WARNING: ${r.unsessioned} trace(s) have no session, device or recordedAt, so they are split by file name and may leak between tune and test.`,
    );
  if (r.sessions < 6)
    o.push(
      `  NOTE: only ${r.sessions} session(s). With so few the test set can be empty or lopsided; record on more devices or days before judging.`,
    );
  o.push("", `still to record, against ${r.target} per scenario per device:`);
  for (const c of r.cells)
    o.push(
      `  ${c.label.padEnd(28)} ${c.device.padEnd(16)} ${String(c.n).padStart(3)}/${r.target}${c.stillNeeded ? `   need ${c.stillNeeded} more` : "   enough to quote a rate"}`,
    );
  if (r.cells.length === 0) o.push("  (no usable traces yet)");
  return o.join("\n");
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith("--"));
  const ti = args.indexOf("--target");
  const target = ti >= 0 ? Number(args[ti + 1]) : TARGET_PER_CELL;
  if (!dir || !Number.isInteger(target) || target < 1) {
    console.error(
      "usage: node scripts/eval-data-check.mjs <folder of traces> [--target 30]",
    );
    process.exit(2);
  }
  const names = readdirSync(dir).filter((f) => f.endsWith(".json"));
  if (names.length === 0) {
    console.error(`no .json traces in ${dir}`);
    process.exit(2);
  }
  const files = names.map((name) => {
    try {
      return { name, json: JSON.parse(readFileSync(join(dir, name), "utf8")) };
    } catch (e) {
      return { name, parseError: e instanceof Error ? e.message : "error" };
    }
  });
  const r = check(files, target);
  console.log(format(r));
  if (r.bad.length) process.exit(1);
}
