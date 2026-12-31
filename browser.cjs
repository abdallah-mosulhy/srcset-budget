const { chromium, firefox, webkit } = require("playwright");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

async function test(engine) {
  const browser = await engine.launch(
    engine === chromium && process.env.CHROME_CHANNEL
      ? { channel: process.env.CHROME_CHANNEL }
      : {},
  );
  try {
    console.log(engine.name(), browser.version());
    const p = await browser.newPage({
      acceptDownloads: true,
      viewport: { width: 1220, height: 945 },
    });
    p.setDefaultTimeout(6000);
    const requests = [],
      errors = [];
    p.on("request", (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url());
    });
    p.on("pageerror", (e) => errors.push(e.message));
    const $ = (sel) => p.locator(sel);
    const click = (sel) => $(sel).click();
    const text = (sel) => $(sel).textContent();
    const download = async (sel) => {
      const [d] = await Promise.all([p.waitForEvent("download"), click(sel)]);
      return JSON.parse(readFileSync(await d.path()));
    };
    const files = (...names) =>
      $("#images").setInputFiles(
        names.map((name, i) => ({
          name,
          mimeType: "image/webp",
          buffer: Buffer.alloc(1000 + 200 * i),
        })),
      );
    await p.goto(pathToFileURL(resolve("index.html")).href);
    assert.equal(await text("#delta"), "36.2% less");
    assert.equal(await $("#assets button").count(), 3);
    if (engine === chromium && process.env.SAVE_PREVIEW)
      await p.screenshot({ path: "preview.png" });
    const map = await download("#widths");
    assert.deepEqual(map.tile, [240, 512, 720, 1200]);
    const report = await download("#report");
    assert.equal(report.saved, 403864200);
    console.log("PASS measured example, width map and report downloads");
    await $("#budget").press("Home");
    assert.equal(await $("#count").inputValue(), "3");
    assert.match(await text("#delta"), /more/);
    await $("#count").fill("12");
    await $("#count").press("Tab");
    assert.match(await text("#marginal"), /0 B/);
    await click('[data-id="tile"]');
    assert.equal(await $("#rows tr").count(), 4);
    await $("#budget").press("End");
    assert.equal(await text("#title"), "Traffic · tile");
    assert.equal((await download("#report")).selected.files, 12);
    console.log("PASS file cap, diminishing returns and asset selection");
    await files("sample-240.webp", "wrong-1200.webp");
    assert.match(await text("#warning"), /prefix/);
    await files("sample-240.webp");
    assert.match(await text("#warning"), /needs/);
    await files("sample-240.webp", "sample-1200.webp");
    assert.ok(await $("#warning").isHidden());
    const catalog = await download("#save");
    const asset = catalog.assets.find((a) => a.id === "tile");
    assert.deepEqual(asset.variants, [
      { width: 240, bytes: 1000 },
      { width: 1200, bytes: 1200 },
    ]);
    assert.ok(!JSON.stringify(catalog).includes("sample-"));
    assert.equal(asset.baseline, undefined);
    console.log("PASS local variant metadata, import rollback and no filenames in catalog");
    await click("#edit");
    await $("#json").fill('{"budget":2,"assets":[]}');
    await click("#apply");
    assert.ok(await $("#invalid").isVisible());
    await $("#json").fill(
      JSON.stringify({
        budget: 1,
        assets: [
          {
            id: "solo",
            traffic: [{ css: 140, dpr: 2, views: 120 }],
            variants: [{ width: 280, bytes: 734 }],
          },
        ],
      }),
    );
    await click("#apply");
    assert.equal(await text("#delta"), "Same transfer");
    assert.equal(await $("#assets button").count(), 1);
    await click("#reset");
    console.log("PASS invalid input and a single feasible width");
    for (const width of [320, 355, 425, 668, 815, 836, 960, 1350]) {
      await p.setViewportSize({ width, height: 852 });
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "overflow at " + width,
      );
    }
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log("PASS desktop, mobile and no HTTP traffic");
  } finally {
    await browser.close();
  }
}
(async () => {
  for (const engine of [chromium, firefox, webkit]) await test(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
