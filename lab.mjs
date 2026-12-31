import { prepare, widthMap } from "./engine.mjs";
const $ = (name) => document.getElementById(name);
const make = (tag, text, cls) => {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
const number = (n) => n.toLocaleString("en-US");
const size = (n) => {
  const units = ["B", "kB", "MB", "GB", "TB", "PB"];
  let v = Math.abs(n),
    k = 0;
  while (v >= 1000 && k < 5) {
    k++;
    v /= 1000;
  }
  return v.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " " + units[k];
};
const change = (saved) => (saved === 0 ? "No change" : (saved > 0 ? "−" : "+") + size(saved));
const asJSON = (data) => JSON.stringify(data, null, 2) + "\n";
let catalog, frontier, result, selected;
function download(file, data) {
  const a = make("a", "");
  a.download = file;
  a.href = URL.createObjectURL(new Blob([asJSON(data)], { type: "application/json" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function graph() {
  const svg = $("curve"),
    { curve, min, max } = frontier;
  const low = curve.at(-1).transfer,
    high = curve[0].transfer;
  const x = (n) => (min === max ? 300 : 8 + (584 * (n - min)) / (max - min));
  const y = (v) => (low === high ? 78 : 8 + (136 * (high - v)) / (high - low));
  const tag = (name, attrs) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, v] of Object.entries(attrs)) el.setAttribute(key, String(v));
    svg.append(el);
  };
  svg.replaceChildren();
  const points = curve.map((t) => x(t.budget) + "," + y(t.transfer)).join(" ");
  tag("polygon", { points: "8,152 " + points + " 592,152", fill: "#e3edff" });
  tag("polyline", { points, fill: "none", stroke: "#2e56d1", "stroke-width": 3 });
  const xx = x(result.budget),
    yy = y(result.selected.transfer);
  tag("line", { x1: xx, x2: xx, y1: 0, y2: 154, stroke: "#173670", "stroke-dasharray": "5 4" });
  tag("ellipse", {
    cx: xx,
    cy: yy,
    rx: 6,
    ry: 6,
    fill: "#173670",
    stroke: "white",
    "stroke-width": 2,
  });
  const next = curve[result.budget - min + 1];
  $("marginal").textContent = next
    ? "One more file would save " +
      size(result.selected.transfer - next.transfer) +
      " across all views."
    : "All candidates fit within the limit.";
}
function details(id) {
  selected = id;
  for (const btn of $("assets").children)
    btn.setAttribute("aria-pressed", String(btn.dataset.id === id));
  const asset = result.assets.find((a) => a.id === selected);
  $("title").textContent = "Traffic · " + asset.id;
  $("rows").replaceChildren();
  asset.selected.traffic.forEach((s, i) => {
    const before = asset.baseline.traffic[i];
    const row = $("rows").insertRow();
    for (const v of [
      s.css,
      s.dpr,
      number(s.views),
      s.required,
      before.chosen,
      s.chosen,
      size(s.bytes),
      change((before.bytes - s.bytes) * s.views),
    ]) {
      row.insertCell().textContent = String(v);
    }
  });
}
function show(limit) {
  result = frontier.at(limit);
  const { selected: chosen, baseline: old, saved } = result;
  $("count").value = String(limit);
  $("budget").value = String(limit);
  const percent = Math.abs((100 * saved) / old.transfer);
  $("delta").classList.toggle("increase", saved < 0);
  $("delta").textContent =
    saved === 0
      ? "Same transfer"
      : (percent < 0.1 ? "<0.1" : percent.toFixed(1)) + "% " + (saved > 0 ? "less" : "more");
  $("cost").textContent =
    saved === 0
      ? "No change in modeled bytes"
      : size(saved) +
        (saved > 0 ? " saved" : " extra") +
        " across " +
        number(result.views) +
        " views";
  const metrics = $("metric");
  metrics.replaceChildren();
  for (const [title, before, after] of [
    ["", "Baseline", "Plan"],
    ["Files", old.files, chosen.files],
    ["Transfer", size(old.transfer), size(chosen.transfer)],
    ["Storage", size(old.storage), size(chosen.storage)],
  ]) {
    metrics.append(make("span", title), make("span", String(before)), make("b", String(after)));
  }
  graph();
  const area = $("assets");
  area.replaceChildren();
  for (const a of result.assets) {
    const btn = make("button", "", "asset");
    btn.dataset.id = a.id;
    const widths = make("span", "", "widths");
    for (const w of a.selected.widths) widths.append(make("span", w + "w"));
    const label = make("span", "");
    label.append(
      make("b", a.id),
      make("small", number(a.selected.traffic.reduce((n, t) => n + t.views, 0)) + " views"),
    );
    const delta = make(
      "span",
      change(a.saved),
      a.saved > 0 ? "positive" : a.saved < 0 ? "negative" : "",
    );
    delta.append(
      make(
        "small",
        a.selected.widths.length +
          " of " +
          catalog.assets.find((x) => x.id === a.id).variants.length +
          " widths",
      ),
    );
    btn.append(label, widths, delta);
    btn.addEventListener("click", () => {
      details(a.id);
      $("warning").hidden = true;
    });
    area.append(btn);
  }
  details(selected);
}
function start(input, isExample = false, focus = null) {
  const plan = prepare(input);
  frontier = plan;
  catalog = input;
  selected = focus ?? resultId(input);
  for (const id of ["budget", "count"]) {
    $(id).min = String(frontier.min);
    $(id).max = String(frontier.max);
  }
  $("min").textContent = frontier.min + " minimum";
  $("max").textContent = frontier.max + " available";
  $("source").textContent =
    (isExample
      ? "Example · Measured WebP sizes with synthetic traffic"
      : "Local catalog · Values supplied by you") +
    " · " +
    input.assets.length +
    " assets";
  $("editor").hidden = true;
  $("warning").hidden = true;
  show(input.budget);
}
function resultId(input) {
  return input.assets[0].id;
}
function snapshot() {
  return { ...catalog, budget: result.budget };
}
function invalid(msg) {
  $("invalid").textContent = msg;
  $("invalid").hidden = false;
}
$("budget").oninput = () => show(Number($("budget").value));
$("count").onchange = () => {
  const value = Number($("count").value);
  show(
    Number.isInteger(value) && value >= frontier.min && value <= frontier.max
      ? value
      : result.budget,
  );
};
$("curve").onclick = (e) => {
  const box = $("curve").getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (((e.clientX - box.left) * 600) / box.width - 8) / 584));
  show(frontier.min + Math.round(frac * (frontier.max - frontier.min)));
};
$("edit").onclick = () => {
  $("editor").hidden = false;
  $("invalid").hidden = true;
  $("json").value = asJSON(snapshot());
  $("json").focus();
};
$("cancel").onclick = () => {
  $("editor").hidden = true;
};
$("reset").onclick = () => start(demo, true);
$("apply").onclick = () => {
  const raw = $("json").value;
  if (raw.length > 8 * 1024 * 1024) return invalid("Use a catalog up to 8 MiB.");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalid("Could not parse this catalog as JSON.");
  }
  try {
    start(data);
  } catch (e) {
    invalid(e.message);
  }
};
$("load").onclick = () => $("input").click();
$("input").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) return invalid("Use a catalog up to 8 MiB.");
  try {
    $("json").value = await file.text();
    $("invalid").hidden = true;
  } catch {
    invalid("Could not open this file.");
  }
};
$("variants").onclick = () => $("images").click();
$("images").onchange = (event) => {
  const files = Array.from(event.target.files);
  event.target.value = "";
  if (!files.length) return;
  try {
    const next = structuredClone(snapshot());
    const asset = next.assets.find((a) => a.id === selected);
    let family = null;
    asset.variants = files.map((file) => {
      const m = /^(.+)-([1-9][0-9]*)\.(avif|webp|png|jpe?g)$/i.exec(file.name);
      if (!m) throw Error("Use names like cover-800.webp with the pixel width at the end.");
      const key = m[1] + "." + m[3].toLowerCase();
      if (family !== null && family !== key)
        throw Error("Select one filename prefix and format at a time.");
      family = key;
      return { width: Number(m[2]), bytes: file.size };
    });
    delete asset.baseline;
    next.budget = Math.min(
      next.budget,
      next.assets.reduce((n, a) => n + a.variants.length, 0),
    );
    start(next, false, selected);
  } catch (e) {
    $("warning").textContent = e.message;
    $("warning").hidden = false;
  }
};
$("save").onclick = () => download("catalog.json", snapshot());
$("widths").onclick = () => download("widths.json", widthMap(result));
$("report").onclick = () => download("plan.json", result);
start(demo, true);
