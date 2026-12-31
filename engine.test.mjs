import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { requiredWidth, fromEleventy, prepare, optimize, widthMap } from "./engine.mjs";
const example = () => JSON.parse(readFileSync("example.json", "utf8"));

function asset(id, bytes = [10, 20, 30], weights = [10, 5, 1]) {
  return {
    id,
    variants: bytes.map((n, k) => ({ width: (k + 1) * 100, bytes: n })),
    traffic: weights.map((views, k) => ({ css: (k + 1) * 100, views })),
  };
}
function problem(budget = 2) {
  return { budget, assets: [asset("test")] };
}
function cli(...args) {
  const r = spawnSync(process.execPath, ["cli.mjs", ...args], { encoding: "utf8" });
  assert.ifError(r.error);
  return r;
}
test("Round fractional slots at the end, with exact thousandths", () => {
  assert.equal(requiredWidth(100.001, 2), 201);
  assert.equal(requiredWidth(100, 1.1), 110);
  assert.equal(requiredWidth(320, 1.25), 400);
  assert.equal(requiredWidth(48.125, 2.125), 103);
  assert.equal(requiredWidth(19), 19);
});
test("Reject nonpositive, excessive or imprecise slot values", () => {
  for (const bad of [-1, 0, NaN, Infinity, 1.1111, "100", null, true])
    assert.throws(() => requiredWidth(bad));
  assert.throws(() => requiredWidth(1, 10.01));
  assert.throws(() => requiredWidth(100001));
});
test("One file covers the largest demand, leaving no undersized requests", () => {
  const r = optimize(problem(1));
  assert.deepEqual(r.selected, { files: 1, transfer: 480, storage: 30 });
  assert.equal(r.baseline.transfer, 230);
  assert.equal(r.saved, -250);
});
test("A second width targets repeated demand", () => {
  const r = optimize(problem());
  assert.deepEqual(r.assets[0].selected.widths, [100, 300]);
  assert.equal(r.selected.transfer, 280);
  assert.equal(r.selected.storage, 40);
});
test("Larger encodings can cost fewer bytes and leave budget unused", () => {
  const p = prepare({ budget: 3, assets: [asset("a", [10, 9, 8])] });
  assert.deepEqual(widthMap(p.at()), { a: [300] });
  assert.deepEqual(
    p.curve.map((c) => c.files),
    [1, 1, 1],
  );
});
test("A larger candidate outside the requested range can win", () => {
  const input = { budget: 1, assets: [asset("x", [40, 50, 6], [30, 2])] };
  assert.deepEqual(widthMap(optimize(input)), { x: [300] });
});
test("Ties prefer fewer outputs", () => {
  assert.equal(optimize({ budget: 3, assets: [asset("x", [10, 10, 10])] }).selected.files, 1);
});
test("A shared budget can favor the busier asset", () => {
  const input = { budget: 3, assets: [asset("quiet"), asset("busy", [10, 20, 30], [100, 3, 1])] };
  assert.deepEqual(widthMap(optimize(input)), { busy: [100, 300], quiet: [300] });
});
test("Explicit baseline counts even unused widths", () => {
  const input = problem();
  input.assets[0].baseline = [300, 200];
  const r = optimize(input);
  assert.equal(r.baseline.files, 2);
  assert.equal(r.baseline.storage, 50);
  assert.equal(r.baseline.transfer, 330);
});
test("Baseline and selected widths sorted independently of catalog order", () => {
  const a = example(),
    b = example();
  b.assets.reverse();
  for (const item of b.assets) {
    item.variants.reverse();
    item.baseline.reverse();
  }
  assert.deepEqual(optimize(a), optimize(b));
});
test("Fixture has the published measured bytes and synthetic traffic", () => {
  const r = optimize(example());
  assert.equal(r.views, 65700);
  assert.equal(r.selected.files, r.baseline.files);
  assert.equal(r.baseline.transfer, 1116632000);
  assert.equal(r.selected.transfer, 712767800);
  assert.equal(r.saved, 403864200);
  assert.deepEqual(widthMap(r), {
    cover: [400, 800, 1200, 1920],
    logo: [960],
    tile: [240, 512, 720, 1200],
  });
});
test("Complete curve is nonincreasing, with sufficient widths and reconciled totals", () => {
  const p = prepare(example());
  let last = Infinity;
  for (const point of p.curve) {
    assert.ok(point.transfer <= last);
    const plan = p.at(point.budget);
    assert.equal(point.transfer, plan.selected.transfer);
    assert.ok(plan.selected.files <= point.budget);
    assert.equal(
      plan.saved,
      plan.assets.reduce((n, a) => n + a.saved, 0),
    );
    for (const asset of plan.assets)
      for (const row of asset.selected.traffic) assert.ok(row.chosen >= row.required);
    last = point.transfer;
  }
});
test("Reports are detached from internal states and the original sample", () => {
  const input = problem(),
    p = prepare(input),
    first = p.at();
  input.assets[0].traffic[0].views = 999;
  p.curve[1].transfer = 0;
  first.assets[0].baseline.traffic.splice(0);
  first.assets[0].selected.widths[0] = 17;
  assert.deepEqual(p.at(), optimize(problem()));
});
test("Eleventy metadata strips paths, preserving actual measured sizes", () => {
  const a = fromEleventy(
    "test",
    { webp: [{ width: 320, outputPath: "hidden", size: 110 }] },
    "webp",
    [{ css: 160, dpr: 2, views: 3 }],
  );
  assert.equal(optimize({ budget: 1, assets: [a] }).selected.transfer, 330);
  assert.ok(!JSON.stringify(a).includes("hidden"));
  assert.throws(() => fromEleventy("test", {}, "webp", []));
});
test("Unknown candidates, duplicate widths or uncovered samples are rejected", () => {
  for (const edit of [
    (a) => a.variants.push(a.variants[0]),
    (a) => (a.traffic[0].dpr = 4),
    (a) => (a.baseline = [100]),
    (a) => (a.baseline = [777]),
    (a) => (a.baseline = [300, 300]),
    (a) => (a.id = "bad name"),
    (a) => (a.traffic = []),
    (a) => (a.variants = []),
    (a) => (a.variants[0].bytes = 1.1),
    (a) => (a.variants[0].width = -1),
    (a) => (a.traffic[0].views = 0),
    (a) => (a.traffic[0].extra = 3),
  ]) {
    const p = problem();
    edit(p.assets[0]);
    assert.throws(() => prepare(p));
  }
});
test("Catalog identity, variant capacity and integer limits", () => {
  assert.throws(() => prepare({ budget: 2, assets: [asset("x"), asset("x")] }));
  assert.throws(() => prepare(problem(4)));
  assert.throws(() => prepare(problem(0)));
  assert.throws(() => prepare(problem(1.5)));
  assert.throws(() => prepare(problem()).at(0));
  assert.throws(() => prepare({ budget: 1, assets: [asset("x", [100, 200], [50000000, 1])] }));
  assert.equal(
    optimize({ budget: 1, assets: [asset("x", [100000000], [50000000])] }).selected.transfer,
    5000000000000000,
  );
});
test("Budget override does not edit its input", () => {
  const p = problem();
  assert.equal(optimize(p, 3).budget, 3);
  assert.equal(p.budget, 2);
});

// Enumerate all useful and redundant subsets independently, then compare
// the transfer / file count / storage objective for every cap.
function enumerate(data) {
  let combinations = [[0, 0, 0]];
  for (const a of data.assets) {
    const options = [];
    for (let mask = 1; mask < 1 << a.variants.length; mask++) {
      const subset = a.variants.filter((_, i) => mask & (1 << i)).sort((a, b) => a.width - b.width);
      let bytes = 0;
      for (const s of a.traffic) {
        const choice = subset.find((v) => v.width >= s.css * (s.dpr ?? 1));
        if (!choice) {
          bytes = Infinity;
          break;
        }
        bytes += choice.bytes * s.views;
      }
      if (Number.isFinite(bytes))
        options.push([bytes, subset.length, subset.reduce((n, v) => n + v.bytes, 0)]);
    }
    combinations = combinations.flatMap((current) =>
      options.map((o) => o.map((k, i) => k + current[i])),
    );
  }
  return combinations.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
}
test("Exact agreement with exhaustive search on 180 seeded catalogs at every cap", () => {
  let state = 312045;
  const rand = (n) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
  for (let trial = 0; trial < 180; trial++) {
    const count = 1 + rand(3);
    const assets = Array.from({ length: count }, (_, i) => {
      const a = asset(
        "id" + i,
        Array.from({ length: 4 }, () => 1 + rand(15)),
      );
      a.traffic = Array.from({ length: 1 + rand(6) }, () => ({
        css: 1 + rand(200),
        dpr: 1 + rand(2),
        views: 1 + rand(12),
      }));
      return a;
    });
    const data = { assets, budget: count };
    const all = enumerate(data);
    for (const p of prepare(data).curve) {
      assert.deepEqual(
        [p.transfer, p.files, p.storage],
        all.find((c) => c[1] <= p.budget),
      );
    }
  }
});
test("CLI produces build-ready maps, reports and the full curve", () => {
  assert.deepEqual(JSON.parse(cli("--demo", "--widths").stdout), widthMap(optimize(example())));
  assert.deepEqual(
    JSON.parse(cli("example.json", "--budget", "5", "--json").stdout),
    optimize(example(), 5),
  );
  assert.equal(JSON.parse(cli("--demo", "--curve").stdout).length, 34);
});
test("CI threshold is optional and still emits a result on failure", () => {
  const failed = cli("--demo", "--budget", "3", "--fail-over-baseline", "--json");
  assert.equal(failed.status, 1);
  assert.ok(JSON.parse(failed.stdout).saved < 0);
  assert.equal(cli("--demo", "--budget", "3").status, 0);
  assert.equal(cli("--demo", "--fail-over-baseline").status, 0);
});
test("Invalid CLI flags, missing files and invalid budgets exit two", () => {
  for (const a of [
    [],
    ["--demo", "--budget", "0"],
    ["--demo", "--json", "--curve"],
    ["absent.json"],
    ["--demo", "--budget", "300"],
  ])
    assert.equal(cli(...a).status, 2);
});
