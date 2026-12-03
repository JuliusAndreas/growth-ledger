#!/usr/bin/env node
// Builds the view-only page of one sheet, for the "last month's sheet" artifact.
//
//   node scripts/render-sheet.mjs <data> [YYYY-MM] > last-sheet.html
//
// <data> is either a Growth Ledger JSON export, or a directory dumped with the
// ArtifactData tool (out_dir) that holds mediums/, entries/ and months/ with one
// <id>.json per document. If the dump has publish/request.json (saved by the app's
// "Publish to view-only page" button) that sheet is rendered; otherwise the sheet due
// under the monthly rule. The scheduled task never dumps publish/, so it always
// follows the monthly rule; the manual task dumps it and renders your last request.
//
// The cards, stats and styles come from artifact/index.html (its "sheet-render"
// script and "app-style" stylesheet), so the page looks exactly like the app.
// The output holds personal entries: never commit it, the repository is public.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

// On the 24th the sheet ending on the 25th replaces the previous one, so from
// Nov 24 to Dec 23 the page shows the November sheet (Oct 26 – Nov 25).
const PUBLISH_DAY = 24;
const TITLE = "Last Month's Sheet";

const [dataPath, sheetArg] = process.argv.slice(2);
if (!dataPath || (sheetArg && !/^\d{4}-\d{2}$/.test(sheetArg))) {
  console.error("usage: node scripts/render-sheet.mjs <export.json | artifactdata-dir> [YYYY-MM]");
  process.exit(2);
}

const page = fs.readFileSync(new URL("../artifact/index.html", import.meta.url), "utf8");
const css = page.match(/<style id="app-style">([\s\S]*?)<\/style>/)[1];
const fonts = page.match(/<link rel="stylesheet" href="(https:\/\/fonts\.googleapis\.com[^"]*)">/)?.[1];
const ctx = vm.createContext({ URL });
vm.runInContext(page.match(/<script id="sheet-render">([\s\S]*?)<\/script>/)[1], ctx);
const R = ctx.SheetRender;

function loadData(p) {
  if (!fs.statSync(p).isDirectory()) return JSON.parse(fs.readFileSync(p, "utf8"));
  const docs = (name) => {
    const dir = path.join(p, name);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.endsWith(".json"))
      .map((f) => ({ id: f.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) }));
  };
  return { mediums: docs("mediums"), entries: docs("entries"), months: docs("months"), request: docs("publish").find((d) => d.id === "request") };
}

const data = loadData(dataPath);
const months = Object.fromEntries((data.months || []).map(({ id, ...v }) => [id, v]));
const today = R.todayKey();
const req = data.request;
const requested = req && /^\d{4}-\d{2}$/.test(req.sheet) ? req.sheet : null;
const sheet = sheetArg || requested || (Number(today.slice(8)) >= PUBLISH_DAY ? today.slice(0, 7) : R.shiftMonth(today.slice(0, 7), -1));
const why = sheetArg ? "given on the command line" : requested ? `requested from the app at ${req.requestedAt}` : "monthly rule";

const list = R.entriesOf(data.entries, sheet);
const cards = R.sheetMediums(data.mediums, list)
  .map((m) => R.mediumCard(m, list.filter((e) => e.mediumId === m.id), { readOnly: true })).join("");
const updated = new Date().toLocaleDateString("en-US", { dateStyle: "medium" });

// No doctype/html/head/body: claude.ai wraps the published file in its own skeleton.
process.stdout.write(`<title>${TITLE}</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fonts ? `<link rel="stylesheet" href="${R.esc(fonts)}">` : ""}
<style>${css}</style>
<div class="wrap">
  <header class="top">
    <div class="brand"><h1>Altar of the old gods</h1><span class="mark">view only</span></div>
    <span class="muted" style="font-size:.85rem">Updated ${R.esc(updated)}</span>
  </header>
  <section class="monthbar" aria-label="Month">
    <div class="monthnav"><div class="sheet-title" style="align-items:flex-start"><h2 style="text-align:left">${R.esc(R.monthLabel(sheet))}</h2><span class="range">${R.esc(R.sheetRange(sheet))}</span></div></div>
    ${R.statsView(sheet, list, months, R.activeOf(data.mediums).length)}
  </section>
  <section class="grid" aria-label="Growth mediums">${cards}</section>
</div>
`);
console.error(`Rendered sheet ${sheet} (${R.sheetRange(sheet)}): ${list.length} entries [${why}]`);
