// Optional native srcset cross-check on the example files. Each image candidate
// gets a distinct local URL so decoded resource reuse cannot influence a peer.
const { chromium, firefox, webkit } = require("playwright");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { writeFileSync, copyFileSync } = require("node:fs");

async function measure(engine, dir, outputs, report) {
  const browser = await engine.launch(
    engine === chromium && process.env.CHROME_CHANNEL
      ? { channel: process.env.CHROME_CHANNEL }
      : {},
  );
  try {
    const cases = [];
    for (const a of report.assets)
      for (const kind of ["baseline", "selected"]) {
        const plan = a[kind];
        for (const sample of plan.traffic) {
          const srcset = plan.widths
            .map((width) => {
              const item = outputs.get(a.id).find((x) => x.width === width);
              const name = "case" + cases.length + "-" + width + ".webp";
              copyFileSync(item.outputPath, join(dir, name));
              return name + " " + width + "w";
            })
            .join(", ");
          const html =
            '<img sizes="' +
            sample.css +
            'px" srcset="' +
            srcset +
            '" style="width:' +
            sample.css +
            'px" alt="">';
          cases.push({ kind, id: a.id, html, ...sample });
        }
      }
    const observed = { baseline: 0, selected: 0 };
    let agree = 0;
    for (const dpr of new Set(cases.map((c) => c.dpr))) {
      const rows = cases.filter((c) => c.dpr === dpr);
      const file = join(dir, "test-" + dpr + ".html");
      writeFileSync(
        file,
        '<!doctype html><meta charset="utf-8"><title>Local source selection</title>' +
          rows.map((c) => c.html).join("\n"),
      );
      const page = await browser.newPage({
        deviceScaleFactor: dpr,
        viewport: { width: 1440, height: 900 },
      });
      await page.goto(pathToFileURL(file).href);
      const values = await page.locator("img").evaluateAll((images) =>
        images.map((img) => ({
          ok: img.complete && img.naturalWidth > 0,
          src: img.currentSrc,
          dpr: window.devicePixelRatio,
        })),
      );
      if (values.length !== rows.length) throw Error("Missing fixture.");
      values.forEach(({ src, ok, dpr: actual }, i) => {
        if (!ok || actual !== dpr) throw Error("Unexpected fixture loading or DPR.");
        const row = rows[i];
        const width = Number(/-(\d+)\.webp$/.exec(src)[1]);
        if (width === row.chosen) agree++;
        else
          console.log(
            "Different choice",
            engine.name(),
            row.kind,
            row.id,
            row.css,
            dpr,
            "model",
            row.chosen,
            "actual",
            width,
          );
        observed[row.kind] += row.views * outputs.get(row.id).find((x) => x.width === width).size;
      });
      await page.close();
    }
    console.log(
      engine.name(),
      browser.version(),
      agree + "/" + cases.length + " choices matched",
      observed,
    );
  } finally {
    await browser.close();
  }
}
exports.verify = async function verify(dir, outputs, report) {
  for (const engine of [chromium, firefox, webkit]) await measure(engine, dir, outputs, report);
};
