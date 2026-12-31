/** Exact optimization under first-sufficient-width selection. No IO. */
const ensure = (ok, message) => {
  if (!ok) throw Error(message);
};
const integer = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
function shape(value, keys) {
  ensure(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).every((k) => keys.includes(k)),
    "Unexpected fields. Check the example format.",
  );
}
function fixed(number, max, name) {
  const ticks = Math.round(number * 1000);
  ensure(
    typeof number === "number" && ticks / 1000 === number && integer(ticks, 1, max * 1000),
    name + " must be positive with at most three decimal places.",
  );
  return ticks;
}
export function requiredWidth(css, dpr = 1) {
  return Math.ceil((fixed(css, 100000, "CSS width") * fixed(dpr, 10, "DPR")) / 1000000);
}
export function fromEleventy(id, metadata, format, traffic, baseline) {
  const variants = metadata?.[format];
  ensure(
    Array.isArray(variants) && variants.length,
    "Expected one format from Eleventy Image metadata.",
  );
  return {
    id,
    traffic,
    variants: variants.map((v) => ({ width: v.width, bytes: v.size })),
    ...(baseline ? { baseline } : {}),
  };
}

function normalize(asset) {
  shape(asset, ["id", "variants", "traffic", "baseline"]);
  const { id, variants, traffic } = asset;
  ensure(
    typeof id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(id),
    "Use a short asset ID with letters, numbers, dots, hyphens or underscores.",
  );
  ensure(
    Array.isArray(variants) && integer(variants.length, 1, 40),
    id + " needs 1–40 candidate widths.",
  );
  const sizes = new Map();
  for (const v of variants) {
    shape(v, ["width", "bytes"]);
    ensure(
      integer(v.width, 1, 100000) && integer(v.bytes, 1, 100000000),
      id + " needs integer widths 1–100,000 and sizes 1–100,000,000 bytes.",
    );
    ensure(!sizes.has(v.width), id + " has a duplicate width.");
    sizes.set(v.width, v.bytes);
  }
  const widths = [...sizes.keys()].sort((x, y) => x - y);
  const baseline = asset.baseline === undefined ? widths : asset.baseline;
  ensure(
    Array.isArray(baseline) &&
      baseline.length &&
      new Set(baseline).size === baseline.length &&
      baseline.every((w) => sizes.has(w)),
    id + " needs distinct baseline widths from its candidates.",
  );
  ensure(
    Array.isArray(traffic) && integer(traffic.length, 1, 500),
    id + " needs 1–500 traffic samples.",
  );
  const needs = traffic.map((v) => {
    shape(v, ["css", "dpr", "views"]);
    const width = requiredWidth(v.css, v.dpr);
    ensure(integer(v.views, 1, 50000000), id + " needs positive integer view counts.");
    ensure(width <= widths.at(-1), id + " needs " + width + "px. Add a larger candidate.");
    return { css: v.css, dpr: v.dpr ?? 1, views: v.views, required: width };
  });
  const base = [...baseline].sort((x, y) => x - y);
  ensure(
    needs.every((n) => n.required <= base.at(-1)),
    id + " baseline cannot cover all requested widths.",
  );
  return { id, widths, sizes, base, needs };
}

function score(asset, widths) {
  let transfer = 0;
  const traffic = asset.needs.map((s) => {
    const chosen = widths.find((w) => w >= s.required);
    const bytes = asset.sizes.get(chosen);
    transfer += bytes * s.views;
    return { ...s, chosen, bytes };
  });
  return {
    widths: [...widths],
    transfer,
    storage: widths.reduce((n, w) => n + asset.sizes.get(w), 0),
    traffic,
  };
}

// For exactly k useful variants ending at j, the last width gets all requests
// strictly above the previous width i and at most width j. A width receiving no
// traffic is never needed under an upper bound, so skip those transitions.
function options(asset) {
  const { needs, widths, sizes } = asset;
  const total = needs.reduce((n, t) => n + t.views, 0);
  const prefix = widths.map((w) => needs.reduce((n, t) => (t.required <= w ? n + t.views : n), 0));
  const n = widths.length;
  const result = [];
  let prev = [];
  for (let k = 1; k <= n; k++) {
    const now = [];
    let best;
    for (let j = k - 1; j < n; j++) {
      const size = sizes.get(widths[j]);
      let winner;
      for (let i = k - 2; i < j; i++) {
        if (k === 1 && i !== -1) break;
        const prior = i === -1 ? { transfer: 0, storage: 0, widths: [] } : prev[i];
        if (!prior) continue;
        const assigned = prefix[j] - (i === -1 ? 0 : prefix[i]);
        if (!assigned) continue;
        const transfer = prior.transfer + size * assigned,
          storage = prior.storage + size;
        if (
          !winner ||
          transfer < winner.transfer ||
          (transfer === winner.transfer && storage < winner.storage)
        ) {
          winner = { transfer, storage, widths: [...prior.widths, widths[j]] };
        }
      }
      now[j] = winner;
      if (
        winner &&
        prefix[j] === total &&
        (!best ||
          winner.transfer < best.transfer ||
          (winner.transfer === best.transfer && winner.storage < best.storage))
      )
        best = winner;
    }
    if (!best) break;
    result.push(best);
    prev = now;
  }
  return result;
}

function sums(summaries) {
  return summaries.reduce(
    (s, r) => ({
      files: s.files + r.widths.length,
      transfer: s.transfer + r.transfer,
      storage: s.storage + r.storage,
    }),
    { files: 0, transfer: 0, storage: 0 },
  );
}

export function prepare(input) {
  shape(input, ["assets", "budget"]);
  ensure(
    Array.isArray(input.assets) && integer(input.assets.length, 1, 128),
    "Supply 1–128 assets.",
  );
  const assets = input.assets
    .map(normalize)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  ensure(new Set(assets.map((a) => a.id)).size === assets.length, "Asset IDs must be unique.");
  const min = assets.length,
    max = assets.reduce((n, a) => n + a.widths.length, 0);
  ensure(max <= 1500, "Use at most 1,500 candidate files across the collection.");
  ensure(
    integer(input.budget, min, max),
    "Budget must be an integer from " + min + " to " + max + ".",
  );
  const views = assets.reduce((sum, a) => sum + a.needs.reduce((n, t) => n + t.views, 0), 0);
  ensure(views <= 50000000, "Keep total views at or below 50,000,000.");
  const bases = assets.map((a) => score(a, a.base));
  const baseline = sums(bases);
  const choices = assets.map(options);
  // Knapsack over independent asset options, with a backpointer for each
  // exact file count. This does not assume decreasing marginal gains.
  let states = [{ transfer: 0, storage: 0 }];
  for (const list of choices) {
    const next = [];
    for (let used = 0; used < states.length; used++) {
      const prev = states[used];
      if (!prev) continue;
      for (const choice of list) {
        const count = used + choice.widths.length;
        const transfer = prev.transfer + choice.transfer,
          storage = prev.storage + choice.storage;
        const old = next[count];
        if (
          !old ||
          transfer < old.transfer ||
          (transfer === old.transfer && storage < old.storage)
        ) {
          next[count] = { transfer, storage, choice, prev };
        }
      }
    }
    states = next;
  }
  const curve = [];
  let cheapest = min;
  for (let budget = min; budget <= max; budget++) {
    if (states[budget] && states[budget].transfer < states[cheapest].transfer) cheapest = budget;
    const state = states[cheapest];
    curve.push({ budget, files: cheapest, transfer: state.transfer, storage: state.storage });
  }
  const initial = input.budget;
  function at(budget = initial) {
    ensure(integer(budget, min, max), "Budget outside the available range.");
    const summary = curve[budget - min];
    let state = states[summary.files];
    const allocations = [];
    for (let i = assets.length - 1; i >= 0; i--) {
      const asset = assets[i];
      const selected = score(asset, state.choice.widths);
      allocations.push({
        id: asset.id,
        baseline: structuredClone(bases[i]),
        selected,
        saved: bases[i].transfer - selected.transfer,
      });
      state = state.prev;
    }
    const selected = { files: summary.files, transfer: summary.transfer, storage: summary.storage };
    return {
      version: 1,
      budget,
      views,
      baseline: { ...baseline },
      selected,
      saved: baseline.transfer - selected.transfer,
      assets: allocations.reverse(),
    };
  }
  return { min, max, curve: structuredClone(curve), at };
}
export function optimize(input, budget) {
  return prepare(budget === undefined ? input : { ...input, budget }).at();
}
export function widthMap(report) {
  return Object.fromEntries(report.assets.map((a) => [a.id, [...a.selected.widths]]));
}
