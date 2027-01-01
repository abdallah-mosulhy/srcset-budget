# Srcset Budget · Responsive image width planning

**You can build nine image files. Which widths belong to which image?**

[**Open the live demo ↗**](https://abdallah-mosulhy.github.io/srcset-budget/) · [More examples](https://abdallah-mosulhy.github.io/kitfold-html/examples.html) · No sign-in

[![Three images → Choose a file budget → Compare transfer](walkthrough.gif)](https://abdallah-mosulhy.github.io/srcset-budget/)

Allocate a shared file limit across a collection of responsive images. Use measured encoding sizes, layout widths, device pixel ratios and request frequency to minimize modeled transfer. Export a width map for your build or explore the trade-off in the browser.

[Try the planner](https://abdallah-mosulhy.github.io/srcset-budget/) · [Download one offline HTML file](https://github.com/abdallah-mosulhy/srcset-budget/releases/download/v1.0.0/srcset-budget.html) · [Node CLI and library](https://github.com/abdallah-mosulhy/srcset-budget/releases/download/v1.0.0/srcset-budget-1.0.0.tgz) · [العربية](README.ar.md)

## Same nine files, 36.2% less modeled transfer

This is a reproducible example using WebP sizes measured on three generated geometric fixtures and **synthetic traffic**. All three assets start with widths 640, 1200 and 1920.

| Asset | Views | Recommended widths | Transfer change |
| --- | ---: | --- | ---: |
| Cover | 8,000 | 400, 800, 1200, 1920 | −51.17 MB |
| Logo | 3,700 | 960 | +5.14 MB |
| Tile | 54,000 | 240, 512, 720, 1200 | −357.84 MB |

Across 65,700 views the total drops from 1,116,632,000 to 712,767,800 bytes. Storage drops from 207,680 to 179,116 bytes. Giving the logo fewer widths increases its transfer but frees two slots for more useful variants elsewhere. In the planner, move the cap from 9 to 12 and watch the extra benefit shrink.

![Interactive budget curve, per-asset widths and byte estimates](preview.png)

## Quick start

The browser planner works from a local file with no network calls. Choose **Edit catalog** to replace the [example JSON](example.json). To update measurements, select an asset and choose **Use local files**. Pick one family of already encoded files such as `hero-480.webp`, `hero-960.webp` and `hero-1920.webp`. The page reads names and byte counts only, trusts the width suffix and resets that asset’s baseline to the imported files.

From a checkout, use Node.js 20+ with no runtime dependencies.

```sh
node cli.mjs --demo
node cli.mjs example.json --budget 9 --widths
node cli.mjs example.json --curve > curve.json
```

```json
{
  "cover": [400, 800, 1200, 1920],
  "logo": [960],
  "tile": [240, 512, 720, 1200]
}
```

Or install the [release archive](https://github.com/abdallah-mosulhy/srcset-budget/releases/latest) into a local Node project.

```sh
npm install --ignore-scripts ./srcset-budget-1.0.0.tgz
npx --no-install srcset-budget --demo --budget 6
```

### Input

Use a separate asset ID for each independent image, crop or format. Split traffic between formats based on expected requests, so a single view is counted once. All candidate files for one asset should show the same content at comparable visual quality.

```json
{
  "budget": 2,
  "assets": [
    {
      "id": "card",
      "variants": [
        {"width": 320, "bytes": 5400},
        {"width": 640, "bytes": 11200},
        {"width": 960, "bytes": 20000}
      ],
      "baseline": [640, 960],
      "traffic": [
        {"css": 300, "dpr": 1, "views": 5000},
        {"css": 320, "dpr": 2, "views": 900},
        {"css": 320, "dpr": 3, "views": 100}
      ]
    }
  ]
}
```

- `css` is the slot width in CSS pixels. Use the width of the actual image slot, which can be much narrower than the viewport. `dpr` defaults to 1.
- `views` is the number of requests represented by that sample. For useful estimates, measure requests that need an image transfer. Avoid double counting cache hits.
- `width` is the encoded pixel width. `bytes` is the measured file size. Omit `baseline` to compare against the complete candidate set.
- Every sample must have a sufficiently wide candidate in both the catalog and the baseline. The planner reports uncovered demand instead of silently lowering resolution.

### CLI options

| Flag | Output |
| --- | --- |
| `--budget N` | Override the maximum number of selected files across all assets |
| `--widths` | Asset IDs mapped to the selected widths |
| `--curve` | Best modeled result for every feasible cap |
| `--json` | Full plan including per-sample choice, storage, transfer and baseline |
| `--fail-over-baseline` | Exit 1 when the selected cap increases total transfer versus the baseline |

Use one output format at a time. Exit 0 indicates success and exit 2 indicates invalid input or arguments. The optional gate still prints the report when it fails. A positive `saved` value means fewer transferred bytes.

## Integrate with Eleventy Image

The library can consume measured [Eleventy Image](https://www.11ty.dev/docs/plugins/image/) metadata. Start with a one-time candidate build, then feed selected widths into subsequent builds.

```js
import Image from "@11ty/eleventy-img"
import { fromEleventy, prepare, widthMap } from "./engine.mjs"

const metadata = await Image("./cover.jpg", {
  formats: ["webp"],
  widths: [400, 800, 1200, 1600]
})
const cover = fromEleventy("cover", metadata, "webp", [
  { css: 360, dpr: 2, views: 4000 },
  { css: 1000, dpr: 1, views: 800 }
])
const planner = prepare({ assets: [cover], budget: 2 })
console.log(widthMap(planner.at()))
console.log(planner.curve)
```

With the archive installed, import from `"srcset-budget"`. To allocate across the site, pass all measured assets together to `prepare`. Reuse `planner.at(cap)` to change the limit without rebuilding the optimization table. `optimize(catalog, cap)` is a one-shot shortcut. Pass the corresponding array from `widthMap(report)` as each asset’s next `widths` option.

Candidate measurements cost build time up front. Retain them between builds and refresh them when the source image, quality or encoder changes. This tool does not remove files from your output directory or generate the `sizes` attribute for your layout.

## Selection model and limits

A sample needs `ceil(css × dpr)` pixels. It receives the smallest selected width that meets that demand. Its transfer cost is the encoded file size times the view count. Storage counts each selected file once. The optimization minimizes transfer first, then the file count, then storage. Unused slots are allowed.

The [browser's responsive image selection](https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images) can depend on hints, zoom, cached resources and device conditions. Verify actual `currentSrc` and network transfers in your application. The estimates exclude cache reuse, protocol overhead, quality differences and format negotiation. A file count is not a prediction of build time or billing.

For each asset the algorithm considers plans ending at each candidate width with exactly k useful variants. Adding a width serves only samples above the previous selected width and at or below the new width. Prefix sums give the number of requests in this interval. A second dynamic program allocates the shared file count among assets. It checks complete per-asset alternatives, including cases where a larger width takes fewer bytes. No monotonic byte-size assumption is required.

- 1–128 assets, 1–40 widths and 1–500 traffic samples per asset, up to 1,500 candidate files in total.
- One positive integer budget between the asset count and the total number of candidates. One selected file per asset is the minimum.
- Integer candidate widths up to 100,000 pixels. Positive integer sizes up to 100,000,000 bytes. Total traffic up to 50,000,000 views. These bounds keep weighted byte totals within the JavaScript safe integer range.
- Positive slot widths up to 100,000 and DPR up to 10, each with at most three decimal places. Files must be valid UTF-8 JSON up to 8 MiB.

## Reproduce and verify

```sh
node --test engine.test.mjs
node bundle.mjs
```

The tests compare all caps of 180 seeded small catalogs against exhaustive subset enumeration. Optional development checks use Eleventy Image 7.1.1 and Playwright with its browsers.

```sh
node measure.mjs
node measure.mjs --browsers
node browser.cjs
```

`measure.mjs` generates synthetic SVG geometry, measures actual WebP files, checks metadata against disk and cleans up its temporary directory. Add `--write` to refresh `example.json` intentionally. Encoder versions and platforms can change byte counts.

`--browsers` loads those WebP variants from fresh local URLs in HTML image elements with an explicit `sizes` hint and emulated device scale factors. In one local test, Chrome 159, Firefox 153 and WebKit 26.5 each matched all **24** baseline and planned `currentSrc` choices. That observation is limited to these fixtures. The weighted byte totals use synthetic views, not measured production traffic.

### Related work

[Gatsby #38794](https://github.com/gatsbyjs/gatsby/issues/38794) discusses image build time. [Next.js #44244](https://github.com/vercel/next.js/issues/44244) covers image sizing surprises. [Responsive Breakpoints](https://responsivebreakpoints.com/) helps choose sizes for individual images and [RespImageLint](https://ausi.github.io/respimagelint/docs.html) checks markup. Srcset Budget handles the separate decision of how to divide one file limit among many assets.

[MIT license](LICENSE)

## Related tools

- [HAR Echoes](https://github.com/abdallah-mosulhy/har-echoes) — Find identical response bodies served from different URLs.
- [Screenshot Lanes](https://github.com/abdallah-mosulhy/screenshot-lanes) — Find the tiny visual change hidden by a large layout shift.
