#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs";
import { prepare, widthMap } from "./engine.mjs";
const usage =
  "srcset-budget <catalog.json | --demo> [--budget N] [--json | --widths | --curve] [--fail-over-baseline]";
function run([file, ...args]) {
  if (file === "--help") {
    console.log(usage);
    return 0;
  }
  if (!file || (file.startsWith("-") && file !== "--demo")) throw Error(usage);
  let mode = null,
    limit,
    gate = false;
  while (args.length) {
    const flag = args.shift();
    if (flag === "--budget" && limit === undefined && /^[1-9]\d*$/.test(args[0]))
      limit = Number(args.shift());
    else if (!mode && ["--json", "--widths", "--curve"].includes(flag)) mode = flag;
    else if (!gate && flag === "--fail-over-baseline") gate = true;
    else throw Error(usage);
  }
  let input;
  try {
    const path = file === "--demo" ? new URL("./example.json", import.meta.url) : file;
    const info = statSync(path);
    if (!info.isFile() || info.size > 8 * 1024 * 1024) throw Error();
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)));
  } catch {
    throw Error("Use a readable UTF-8 JSON catalog up to 8 MiB.");
  }
  const p = prepare(limit === undefined ? input : { ...input, budget: limit });
  const report = p.at();
  if (mode)
    console.log(
      JSON.stringify(
        mode === "--curve" ? p.curve : mode === "--widths" ? widthMap(report) : report,
        null,
        2,
      ),
    );
  else {
    console.log("Variant cap " + report.budget + " | " + report.views + " modeled views");
    console.log("Files " + report.baseline.files + " -> " + report.selected.files);
    console.log(
      "Transfer " + report.baseline.transfer + " -> " + report.selected.transfer + " bytes",
    );
    console.log("Storage " + report.baseline.storage + " -> " + report.selected.storage + " bytes");
    for (const a of report.assets) console.log(a.id + "  " + a.selected.widths.join(", ") + " px");
  }
  return gate && report.saved < 0 ? 1 : 0;
}
try {
  process.exitCode = run(process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
}
