import test from "node:test";
import assert from "node:assert/strict";
import {
  wilson,
  splitOf,
  sampling,
  problemsWith,
  contentHash,
  coverage,
} from "./eval-lib.mjs";
import { check, format } from "./eval-data-check.mjs";

const good = (over = {}) => ({
  label: "phone_drop",
  expect: "fall",
  device: "iphone-x",
  samples: Array.from({ length: 200 }, (_, i) => ({
    t: i * 20,
    x: 0,
    y: 0,
    z: 1 + (i % 7) * 0.001,
  })),
  ...over,
});

test("wilson: n = 0 is null; 0 of 6 is not 'zero risk'; 6 of 6 is not certainty", () => {
  assert.equal(wilson(0, 0), null);
  const z = wilson(0, 6);
  assert.equal(z.lo, 0);
  assert.ok(z.hi > 0.3, `0 of 6 still allows a ~39% rate, got ${z.hi}`);
  const all = wilson(6, 6);
  assert.ok(all.hi > 0.999);
  assert.ok(all.lo < 0.7);
});
test("wilson narrows as n grows", () => {
  const a = wilson(3, 30),
    b = wilson(30, 300);
  assert.ok(b.hi - b.lo < a.hi - a.lo);
});
test("split is deterministic, by session, and roughly 70/30", () => {
  assert.equal(splitOf("s1"), splitOf("s1"));
  const sets = { tune: 0, test: 0 };
  for (let i = 0; i < 1000; i++) sets[splitOf(`session-${i}`)]++;
  assert.ok(sets.tune > 600 && sets.tune < 800, JSON.stringify(sets));
});
test("sampling reports the median gap and rate", () => {
  assert.deepEqual(sampling([{ t: 0 }, { t: 20 }, { t: 40 }, { t: 100 }]), {
    medianGapMs: 20,
    hz: 50,
  });
  assert.deepEqual(sampling([{ t: 0 }]), { medianGapMs: null, hz: null });
});
test("problemsWith names what is wrong in plain words", () => {
  assert.deepEqual(problemsWith(good()), []);
  assert.match(
    problemsWith(good({ expect: "crash" })).join(),
    /expect must be/,
  );
  assert.match(problemsWith(good({ label: " " })).join(), /no label/);
  assert.match(problemsWith(good({ device: "" })).join(), /no device/);
  assert.match(problemsWith(good({ samples: [] })).join(), /no samples/);
  assert.match(
    problemsWith(
      good({
        samples: [
          { t: 0, x: 0, y: 0, z: 1 },
          { t: 0, x: 0, y: 0, z: 1 },
        ],
      }),
    ).join(),
    /time must increase/,
  );
  assert.match(
    problemsWith(good({ samples: [{ t: 0, x: "a", y: 0, z: 1 }] })).join(),
    /not numeric/,
  );
  assert.match(
    problemsWith(
      good({
        samples: Array.from({ length: 50 }, (_, i) => ({
          t: i * 200,
          x: 0,
          y: 0,
          z: 1,
        })),
      }),
    ).join(),
    /too coarse/,
  );
  assert.match(
    problemsWith(
      good({
        samples: Array.from({ length: 40 }, (_, i) => ({
          t: i * 20,
          x: 0,
          y: 0,
          z: 1,
        })),
      }),
    ).join(),
    /only .* s long/,
  );
  assert.deepEqual(problemsWith(null), ["not an object"]);
});
test("contentHash finds a copied trace", () =>
  assert.equal(contentHash(good()), contentHash(good({ label: "other" }))));
test("coverage counts per scenario and device and says how many are still needed", () => {
  const c = coverage([good(), good(), good({ device: "pixel" })], 3);
  assert.deepEqual(
    c.map((x) => [x.device, x.n, x.stillNeeded]),
    [
      ["iphone-x", 2, 1],
      ["pixel", 1, 2],
    ],
  );
});
test("check: bad files are listed with reasons, copies are left out, and the format says what is still needed", () => {
  const files = [
    { name: "a.json", json: good() },
    { name: "copy.json", json: good() },
    { name: "bad.json", json: good({ expect: "x" }) },
    { name: "broken.json", parseError: "Unexpected token" },
    {
      name: "b.json",
      json: good({
        samples: good().samples.map((s) => ({ ...s, z: s.z + 0.5 })),
      }),
    },
  ];
  const r = check(files, 30);
  assert.equal(r.usable, 2);
  assert.equal(r.bad.length, 2);
  assert.equal(r.dupes.length, 1);
  assert.equal(r.cells[0].stillNeeded, 28);
  const text = format(r);
  assert.match(text, /UNUSABLE bad\.json/);
  assert.match(text, /UNUSABLE broken\.json: not valid JSON/);
  assert.match(text, /REPEAT copy\.json/);
  assert.match(text, /need 28 more/);
  assert.match(text, /50 Hz/);
});

import { sessionKey } from "./eval-lib.mjs";
test("sessionKey: explicit session, else one device on one day (what the phone recorder writes), else the file name", () => {
  assert.equal(
    sessionKey(
      { session: "s9", device: "d", recordedAt: "2026-12-10T10:00:00Z" },
      "f.json",
    ),
    "s9",
  );
  assert.equal(
    sessionKey(
      { device: "pixel", recordedAt: "2026-12-10T10:00:00Z" },
      "a.json",
    ),
    "pixel|2026-12-10",
  );
  assert.equal(
    sessionKey(
      { device: "pixel", recordedAt: "2026-12-10T23:59:00Z" },
      "b.json",
    ),
    "pixel|2026-12-10",
  );
  assert.notEqual(
    sessionKey(
      { device: "pixel", recordedAt: "2026-12-11T00:01:00Z" },
      "c.json",
    ),
    "pixel|2026-12-10",
  );
  assert.equal(sessionKey({ label: "x" }, "f.json"), "f.json");
  assert.equal(
    sessionKey({ device: "pixel", recordedAt: "yesterday" }, "f.json"),
    "f.json",
  );
});
test("check warns when traces have no session and when there are very few sessions", () => {
  const r = check([{ name: "a.json", json: good() }], 30);
  assert.equal(r.unsessioned, 1);
  const text = format(r);
  assert.match(text, /WARNING: 1 trace\(s\) have no session/);
  assert.match(text, /NOTE: only 1 session/);
});
