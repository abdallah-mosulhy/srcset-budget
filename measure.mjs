// Rebuild the example measurements from self-contained geometric SVG fixtures.
// Optional dev dependency only. No remote images or external fonts.
import Image from "@11ty/eleventy-img";
import { mkdtempSync, statSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fromEleventy, prepare } from "./engine.mjs";
function art(n) {
  const parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><path fill="#192d49" d="M0 0h1920v1080H0z"/>',
  ];
  for (let i = 0; i < n; i++) {
    const size = 20 + ((i * 47) % 180);
    const color = ["#6dd2ae", "#ffe195", "#ee6251", "#3884ad", "#fef6eb"][i % 5];
    parts.push(
      '<circle cx="' +
        ((i * 271) % 1920) +
        '" cy="' +
        ((i * 91) % 1080) +
        '" r="' +
        size +
        '" fill="' +
        color +
        '" opacity="0.78"/>',
    );
  }
  parts.push("</svg>");
  return Buffer.from(parts.join(""));
}
const dir = mkdtempSync(join(tmpdir(), "srcset-budget-"));
const assets = [];
const outputs = new Map();
try {
  for (const [id, count, traffic] of [
    [
      "cover",
      125,
      [
        [360, 1, 2100],
        [390, 2, 3300],
        [640, 1.5, 1300],
        [1200, 1, 840],
        [960, 2, 460],
      ],
    ],
    [
      "tile",
      44,
      [
        [224, 1, 25000],
        [256, 2, 18000],
        [336, 2, 9400],
        [384, 3, 1600],
      ],
    ],
    [
      "logo",
      8,
      [
        [160, 1, 1500],
        [240, 2, 1600],
        [320, 3, 600],
      ],
    ],
  ]) {
    const data = await Image(art(count), {
      widths: [240, 320, 400, 480, 512, 640, 720, 800, 960, 1200, 1440, 1920],
      formats: ["webp"],
      outputDir: dir,
      urlPath: "/fixtures/",
    });
    for (const item of data.webp) {
      if (item.size !== statSync(item.outputPath).size)
        throw Error("Metadata and on-disk bytes disagree.");
    }
    outputs.set(id, data.webp);
    assets.push(
      fromEleventy(
        id,
        data,
        "webp",
        traffic.map(([css, dpr, views]) => ({ css, dpr, views })),
        [640, 1200, 1920],
      ),
    );
  }
  const input = { budget: 9, assets };
  const result = prepare(input).at();
  console.log(result.baseline, result.selected, result.saved);
  if (process.argv.includes("--browsers")) {
    const { verify } = await import("./native.cjs");
    await verify(dir, outputs, result);
  }
  if (process.argv.includes("--write"))
    writeFileSync("example.json", JSON.stringify(input, null, 2) + "\n");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
