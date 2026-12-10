import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MIN_N, evaluate, report } from "./eval-motion.mjs";

const require = createRequire(import.meta.url);
const { detectMotion } = require("../packages/safety-domain/dist/index.js");

function trace(segs) {
  const out = [];
  let t = 0,
    n = 0;
  for (const [ms, g] of segs)
    for (let k = 0; k < Math.round(ms / 20); k++, t += 20, n++)
      out.push({ t, x: 0.01 * Math.sin(n), y: 0, z: g });
  return out;
}
const drop = trace([
  [1000, 1],
  [450, 0.05],
  [40, 8],
  [3000, 1],
]);
const walk = trace([[6000, 1]]);

test("counts hits and false alarms against what was expected", () => {
  const e = evaluate(
    [
      { label: "phone_drop", expect: "fall", device: "a", samples: drop },
      { label: "walking", expect: "none", device: "a", samples: walk },
      { label: "phone_drop", expect: "impact", device: "b", samples: drop },
    ],
    detectMotion,
  );
  assert.deepEqual(e.detection, { n: 2, hit: 1 });
  assert.deepEqual(e.falseAlarm, { n: 1, fired: 0 });
  assert.equal(e.byLabel.get("phone_drop").ok, 1);
  assert.equal(e.byDevice.get("a").n, 2);
});

test("a detector firing on something it should ignore is counted as a false alarm", () => {
  const e = evaluate(
    [{ label: "ride", expect: "none", samples: drop }],
    detectMotion,
  );
  assert.deepEqual(e.falseAlarm, { n: 1, fired: 1 });
  assert.equal(e.byDevice.get("unknown").n, 1);
});

test("a too-coarse or too-short trace is counted as abstained, not as a miss it hides", () => {
  const e = evaluate(
    [
      {
        label: "x",
        expect: "fall",
        samples: drop.filter((_, i) => i % 6 === 0),
      },
      { label: "y", expect: "fall", samples: drop.slice(0, 5) },
    ],
    detectMotion,
  );
  assert.equal(e.abstained, 2);
});

test("the report refuses to imply a claim from a small sample, and shows n", () => {
  const text = report(
    evaluate(
      [{ label: "phone_drop", expect: "fall", samples: drop }],
      detectMotion,
    ),
  );
  assert.match(text, /NO CLAIM \(n=1 < 30\)/);
  assert.match(text, /1\/1 = 100%/);
  assert.equal(MIN_N, 30);
});

test("with no positives or no negatives the rate is n/a, not 0% or 100%", () => {
  const text = report(
    evaluate(
      [{ label: "walking", expect: "none", samples: walk }],
      detectMotion,
    ),
  );
  assert.match(text, /caught: 0\/0 = n\/a/);
});

test("the report puts misses and false alarms first, with an interval, and shows scenario x device cells", () => {
  const e = evaluate(
    [
      { label: "phone_drop", expect: "fall", device: "a", samples: drop },
      { label: "phone_drop", expect: "fall", device: "b", samples: walk }, // a miss
      { label: "walking", expect: "none", device: "a", samples: walk },
    ],
    detectMotion,
  );
  const text = report(e, { split: "test" });
  const lines = text.split("\n");
  assert.match(lines[0], /^SET: test \(held out/);
  assert.ok(
    lines.findIndex((l) => l.startsWith("MISSED")) <
      lines.findIndex((l) => l.startsWith("caught")),
    "misses come before catches",
  );
  assert.match(text, /MISSED events it should have caught: 1 of 2 .*95% CI/);
  assert.match(text, /phone_drop @ a/);
  assert.match(text, /phone_drop @ b/);
  assert.equal(e.misses, 1);
});
test("a tuning set or the whole set is labelled as NOT evidence", () => {
  const e = evaluate(
    [{ label: "w", expect: "none", device: "a", samples: walk }],
    detectMotion,
  );
  assert.match(report(e, { split: "tune" }), /NOT evidence/);
  assert.match(report(e, { split: "all" }), /NOT evidence/);
});

test("the CLI refuses a folder with an unusable trace instead of counting it", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { spawnSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "evalcli-"));
  writeFileSync(
    join(dir, "bad.json"),
    JSON.stringify({ label: "x", expect: "crash", device: "d", samples: [] }),
  );
  const r = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("./eval-motion.mjs", import.meta.url)),
      dir,
      "--split",
      "all",
    ],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not usable traces.*eval-data-check/);
  assert.equal(r.stdout, "");
});
