#!/usr/bin/env node
// X-Ray job 1: turn Knip's JSON into a plain-English summary.
//
//   npx -y knip@6.44.2 --config xray/knip.json --reporter json --no-exit-code > xray/reports/knip.json
//   node xray/tools/knip-summary.mjs            # writes xray/reports/knip-summary.md
//   node xray/tools/knip-summary.mjs --check    # fails if the summary's counts don't match the JSON
//
// Reads only xray/reports/knip.json and line counts of the flagged files. Changes nothing else.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const JSON_PATH = join(ROOT, 'xray/reports/knip.json');
const MD_PATH = join(ROOT, 'xray/reports/knip-summary.md');
const KNIP_VERSION = '6.44.2';

// Knip issue categories, in the order we show them, with a plain-English label.
const CATEGORIES = [
  ['files', 'Unused files', 'Nothing in the app imports them.'],
  ['exports', 'Unused exports', 'A file shares a function or value that nothing else uses.'],
  ['types', 'Unused exported types', 'Same as above, for TypeScript types.'],
  ['duplicates', 'Duplicate exports', 'The same thing is exported under two names.'],
  ['enumMembers', 'Unused enum members', 'An option in a fixed list that nothing uses.'],
  ['namespaceMembers', 'Unused namespace members', 'A member of a grouped export that nothing uses.'],
  ['dependencies', 'Unused dependencies', 'A package in package.json that no code imports.'],
  ['devDependencies', 'Unused dev dependencies', 'A developer-only package that nothing uses.'],
  ['optionalPeerDependencies', 'Unused optional peer dependencies', ''],
  ['unlisted', 'Unlisted dependencies', 'Code imports a package that package.json does not list.'],
  ['binaries', 'Unlisted binaries', 'A script runs a command-line tool that is not installed as a package.'],
  ['unresolved', 'Unresolved imports', 'An import points at something that cannot be found.'],
  ['catalog', 'Catalog entries', ''],
  ['catalogReferences', 'Catalog references', ''],
];

// Count one category across all issues. Lists count their items; maps count their members.
function countCategory(issues, key) {
  let n = 0;
  for (const issue of issues) {
    const v = issue[key];
    if (Array.isArray(v)) n += v.length;
    else if (v && typeof v === 'object') for (const x of Object.values(v)) n += Array.isArray(x) ? x.length : 1;
  }
  return n;
}

export function computeCounts(report) {
  const issues = report.issues ?? [];
  return Object.fromEntries(CATEGORIES.map(([key]) => [key, countCategory(issues, key)]));
}

function lineCount(file) {
  const p = join(ROOT, file);
  if (!existsSync(p)) return 0;
  return readFileSync(p, 'utf8').split('\n').length;
}

// Top-level area of a file, e.g. src/lib/foo/bar.ts -> src/lib
function area(file) {
  const parts = file.split('/');
  return parts[0] === 'src' && parts.length > 2 ? `src/${parts[1]}` : parts.slice(0, -1).join('/') || parts[0];
}

function build(report) {
  const issues = report.issues ?? [];
  const counts = computeCounts(report);
  const unusedFiles = issues.filter((i) => (i.files ?? []).length > 0).map((i) => i.file);
  const withLines = unusedFiles.map((f) => ({ file: f, lines: lineCount(f) }));
  const legacy = withLines.filter((f) => f.file.startsWith('src/_legacy/'));
  const live = withLines.filter((f) => !f.file.startsWith('src/_legacy/'));
  const top = [...live].sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file)).slice(0, 30);

  const byArea = new Map();
  for (const f of withLines) {
    const a = area(f.file);
    const e = byArea.get(a) ?? { files: 0, lines: 0 };
    e.files += 1; e.lines += f.lines;
    byArea.set(a, e);
  }
  const exportsByArea = new Map();
  for (const i of issues) {
    const n = (i.exports?.length ?? 0) + (i.types?.length ?? 0);
    if (n) exportsByArea.set(area(i.file), (exportsByArea.get(area(i.file)) ?? 0) + n);
  }

  const deps = issues.flatMap((i) => (i.dependencies ?? []).map((d) => d.name));
  const devDeps = issues.flatMap((i) => (i.devDependencies ?? []).map((d) => d.name));
  const unlisted = issues.flatMap((i) => (i.unlisted ?? []).map((d) => `${d.name} (in ${i.file})`));
  const binaries = issues.flatMap((i) => (i.binaries ?? []).map((d) => `${d.name} (in ${i.file})`));
  const fmt = (n) => n.toLocaleString('en-US');

  const L = [];
  L.push('# X-Ray job 1: unused-code suspects');
  L.push('');
  L.push('> **Suspects, not verdicts.** Everything below is a *static-analysis suspect*: a tool read the code and could');
  L.push('> not find who uses it. It has **not** been checked against the running app, and odd code is often load-bearing.');
  L.push('> **Nothing here is safe to delete on this evidence alone.** On the X-Ray map these become **gray** boxes (a label,');
  L.push('> never an action) until runtime evidence (job 2) says otherwise.');
  L.push('');
  L.push(`Tool: Knip ${KNIP_VERSION} (run with \`npx\`, nothing added to package.json). Config: \`xray/knip.json\`.`);
  L.push('Raw results: `xray/reports/knip.json`. This file is generated by `node xray/tools/knip-summary.mjs`; don\'t edit it by hand.');
  L.push('');
  L.push('## In plain English');
  L.push('');
  L.push(`- **${fmt(counts.files)} files** (${fmt(withLines.reduce((s, f) => s + f.lines, 0))} lines) are not imported by any page, API route, script or config.`);
  L.push(`  ${fmt(legacy.length)} of them are in \`src/_legacy/\`, a folder that is already labelled legacy and left out of the type check;`);
  L.push(`  the other **${fmt(live.length)}** (${fmt(live.reduce((s, f) => s + f.lines, 0))} lines) sit among the live code.`);
  L.push(`- **${fmt(counts.exports + counts.types)}** functions, values and types are shared by a file but used nowhere else.`);
  L.push(`- **${fmt(counts.dependencies + counts.devDependencies)}** installed packages look unused, and **${fmt(counts.unlisted)}** are used but not listed.`);
  L.push('- Unreachable code often comes in whole clusters: a screen nobody opens still imports its own helpers, so the');
  L.push('  helpers look "used" by each other but nothing in the app reaches the cluster. Job 3 groups these into systems.');
  L.push('');
  L.push('## Counts per category');
  L.push('');
  L.push('| Category | Count | What it means |');
  L.push('|---|---:|---|');
  for (const [key, label, meaning] of CATEGORIES) {
    if (counts[key] === 0 && !meaning) continue;
    L.push(`| ${label} (\`${key}\`) | ${fmt(counts[key])} | ${meaning} |`);
  }
  L.push('');
  L.push('## Where the suspects are');
  L.push('');
  L.push('| Area | Unused files | Their lines | Unused exports + types |');
  L.push('|---|---:|---:|---:|');
  const areas = new Set([...byArea.keys(), ...exportsByArea.keys()]);
  for (const a of [...areas].sort((x, y) => (byArea.get(y)?.lines ?? 0) - (byArea.get(x)?.lines ?? 0) || x.localeCompare(y))) {
    const e = byArea.get(a) ?? { files: 0, lines: 0 };
    L.push(`| \`${a}\` | ${fmt(e.files)} | ${fmt(e.lines)} | ${fmt(exportsByArea.get(a) ?? 0)} |`);
  }
  L.push('');
  L.push('## Top 30 suspect files');
  L.push('');
  L.push('The 30 biggest unused files **outside** `src/_legacy/`, by line count. Big and unreachable is where a wrong');
  L.push('guess would cost most, so these are the first to check against runtime evidence.');
  L.push('');
  L.push('| # | File | Lines |');
  L.push('|---:|---|---:|');
  top.forEach((f, i) => L.push(`| ${i + 1} | \`${f.file}\` | ${fmt(f.lines)} |`));
  L.push('');
  L.push('## Packages');
  L.push('');
  L.push(`- **Unused dependencies (${deps.length}):** ${deps.length ? deps.map((d) => `\`${d}\``).join(', ') : 'none'}`);
  L.push(`- **Unused dev dependencies (${devDeps.length}):** ${devDeps.length ? devDeps.map((d) => `\`${d}\``).join(', ') : 'none'}`);
  L.push(`- **Unlisted (${unlisted.length}):** ${unlisted.length ? unlisted.map((d) => `\`${d}\``).join(', ') : 'none'}`);
  L.push(`- **Unlisted binaries (${binaries.length}):** ${binaries.length ? binaries.map((d) => `\`${d}\``).join(', ') : 'none'}`);
  L.push('');
  L.push('A package can be used in ways Knip cannot see (loaded by name at runtime, from CSS, from a worker or a');
  L.push('`patch-package` patch). Treat these as suspects too. **Known false alarm:** `tailwindcss` is used by');
  L.push('`src/app/globals.css` (`@import "tailwindcss"`), which Knip does not read. `tw-animate-css`,');
  L.push('`tailwindcss-animate` and `@tailwindcss/typography` were not found in any CSS file either, so they stay suspects.');
  L.push('');
  L.push('## How this was measured (and its blind spots)');
  L.push('');
  L.push('- **Starting points:** every Next.js page, layout, route and special file under `src/app/`, `src/middleware.ts`,');
  L.push('  everything in `scripts/`, the config files, and the tests that `vitest.config.ts` runs (`src/__tests__/`).');
  L.push('  Anything not reachable from those by imports is reported.');
  L.push('- **Left out:** `src/vendor/` (the vendored LTX editor, third-party code). Folders outside `src/` and `scripts/`');
  L.push('  (`sidecar/`, `debugger/`, `tools/`, `beta/` …) are not scanned.');
  L.push('- **Blind spots:** code loaded by a computed name, files used only by a web worker or an HTML page, and anything');
  L.push('  wired by string at runtime look unused here. That is why this is evidence for job 2 to confirm, not a verdict.');
  L.push('- Test files under `src/academy/` show as unused because `vitest.config.ts` only runs tests in `src/__tests__/`:');
  L.push('  they exist but `npm test` never runs them.');
  L.push('');
  L.push('## Check');
  L.push('');
  L.push('`node xray/tools/knip-summary.mjs --check` recounts `knip.json` and compares it with the counts table above.');
  L.push('');
  return { md: L.join('\n'), counts };
}

// Read the counts table back out of the markdown, to prove it matches the JSON.
function parseCounts(md) {
  const out = {};
  for (const m of md.matchAll(/^\| .*\(`(\w+)`\) \| ([\d,]+) \|/gm)) out[m[1]] = Number(m[2].replace(/,/g, ''));
  return out;
}

const report = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
if (process.argv.includes('--check')) {
  if (!existsSync(MD_PATH)) { console.error('FAIL: knip-summary.md is missing'); process.exit(1); }
  const want = computeCounts(report);
  const got = parseCounts(readFileSync(MD_PATH, 'utf8'));
  const bad = Object.entries(want).filter(([k, v]) => (got[k] ?? 0) !== v);
  if (bad.length) {
    for (const [k, v] of bad) console.error(`FAIL: ${k}: JSON has ${v}, summary says ${got[k] ?? 'nothing'}`);
    process.exit(1);
  }
  console.log(`OK: summary counts match knip.json (${Object.entries(want).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(', ')})`);
} else {
  const { md } = build(report);
  writeFileSync(MD_PATH, md);
  console.log(`wrote ${MD_PATH}`);
}
