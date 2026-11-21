#!/usr/bin/env node
// X-Ray job 3: StoryTown as ~25 systems.
//
//   # 1) import graph (re-run when the code changes)
//   npx -y dependency-cruiser@18.7.2 src --ts-config tsconfig.json --no-config --output-type json > /tmp/dc.json
//   node xray/tools/systems.mjs --cruise /tmp/dc.json     # writes xray/reports/imports.json, then 2)
//   # 2) systems (re-run after a new recorded session or a Knip run)
//   node xray/tools/systems.mjs                           # fills evidence/status/edges/unassigned in xray/systems.json
//
// The hand-written part of systems.json (id, name, whatItDoes, kind, paths) is kept as is. Everything else is
// recomputed from evidence: xray/reports/imports.json, xray/reports/knip.json, xray/coverage/*/files.json.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SYSTEMS = join(ROOT, 'xray/systems.json');
const IMPORTS = join(ROOT, 'xray/reports/imports.json');
const KNIP = join(ROOT, 'xray/reports/knip.json');
const COVERAGE = join(ROOT, 'xray/coverage');
const DEPCRUISE_VERSION = '18.7.2';
export const STATUSES = ['green', 'yellow', 'gray', 'blue', 'purple'];
// Gray when this share of a system's lines sits in files Knip finds unreachable and nothing ran.
const GRAY_SHARE = 0.8;

// Every code file under src/ (the same set coverage.mjs counts, plus .d.ts declarations).
export function listSrcFiles(dir = join(ROOT, 'src'), out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e), st = statSync(p);
    if (st.isDirectory()) listSrcFiles(p, out);
    else if (/\.(tsx?|jsx?|mjs|cjs)$/.test(e)) out.push(relative(ROOT, p).split(sep).join('/'));
  }
  return out.sort();
}

// All systems whose paths match a file, with the matched path length. The owner is the longest match.
export function matchesFor(file, systems) {
  const m = [];
  for (const s of systems) for (const p of s.paths) if (file.startsWith(p)) m.push({ id: s.id, path: p, len: p.length });
  return m.sort((a, b) => b.len - a.len);
}

export function assign(files, systems) {
  const owner = new Map(), unassigned = [], ties = [];
  for (const f of files) {
    const m = matchesFor(f, systems);
    if (!m.length) { unassigned.push(f); continue; }
    if (m.length > 1 && m[0].len === m[1].len && m[0].id !== m[1].id) ties.push({ file: f, systems: [m[0].id, m[1].id] });
    owner.set(f, m[0].id);
  }
  return { owner, unassigned, ties };
}

function lines(file) { try { return readFileSync(join(ROOT, file), 'utf8').split('\n').length; } catch { return 0; } }

// dependency-cruiser JSON -> compact imports.json (src -> src edges, plus npm packages per file).
function writeImports(cruisePath) {
  const dc = JSON.parse(readFileSync(cruisePath, 'utf8'));
  const edges = [], npm = {};
  let unresolved = 0;
  for (const m of dc.modules) {
    if (!m.source.startsWith('src/')) continue;
    for (const d of m.dependencies) {
      const t = d.dependencyTypes || [];
      if (d.couldNotResolve) { unresolved++; continue; }
      if (d.resolved.startsWith('src/')) {
        if (!/\.(tsx?|jsx?|mjs|cjs)$/.test(d.resolved)) continue; // css, json, images
        const flags = (d.dynamic ? 'd' : '') + (t.includes('type-only') ? 't' : '');
        edges.push(flags ? [m.source, d.resolved, flags] : [m.source, d.resolved]);
      } else if (t.some((x) => x.startsWith('npm') || x === 'core')) {
        const pkg = d.module.startsWith('@') ? d.module.split('/').slice(0, 2).join('/') : d.module.split('/')[0];
        (npm[m.source] ??= new Set()).add(pkg);
      }
    }
  }
  edges.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const out = {
    tool: `dependency-cruiser ${DEPCRUISE_VERSION}`,
    command: `npx -y dependency-cruiser@${DEPCRUISE_VERSION} src --ts-config tsconfig.json --no-config --output-type json`,
    note: 'edges: [from, to, flags?] between src files; flags d = dynamic import(), t = type-only. npm: outside packages each file imports.',
    modules: dc.modules.filter((m) => m.source.startsWith('src/')).length,
    edgeCount: edges.length, unresolved,
    edges,
    npm: Object.fromEntries(Object.entries(npm).sort().map(([k, v]) => [k, [...v].sort()])),
  };
  writeFileSync(IMPORTS, JSON.stringify(out) + '\n');
  console.log(`wrote ${relative(ROOT, IMPORTS)}: ${out.modules} modules, ${edges.length} edges`);
}

function readCoverage() {
  const ran = new Map(); const sessions = [];
  if (!existsSync(COVERAGE)) return { ran, sessions };
  for (const d of readdirSync(COVERAGE).sort()) {
    const p = join(COVERAGE, d, 'files.json');
    if (!existsSync(p)) continue;
    const r = JSON.parse(readFileSync(p, 'utf8'));
    sessions.push(d);
    for (const f of r.files) if (f.hit > 0) (ran.get(f.path) ?? ran.set(f.path, new Set()).get(f.path)).add(d);
  }
  return { ran, sessions };
}

function readKnip() {
  if (!existsSync(KNIP)) return new Set();
  const k = JSON.parse(readFileSync(KNIP, 'utf8'));
  return new Set((k.issues || []).filter((i) => (i.files || []).length).map((i) => i.file));
}

const isEntry = (f) => /^src\/app\/.*\/(page|layout|route)\.(tsx?|jsx?)$/.test(f) || /^src\/app\/(page|layout)\.tsx$/.test(f) || f === 'src/middleware.ts';
const route = (f) => f.replace(/^src\/app/, '').replace(/\/\([^)]+\)/g, '').replace(/\/(page|layout|route)\.(tsx?|jsx?)$/, '') || '/';

export function build() {
  const doc = JSON.parse(readFileSync(SYSTEMS, 'utf8'));
  const systems = doc.systems;
  const files = listSrcFiles();
  const { owner, unassigned, ties } = assign(files, systems);
  if (ties.length) throw new Error(`files claimed by two systems with the same path length: ${JSON.stringify(ties.slice(0, 5))}`);
  const imports = existsSync(IMPORTS) ? JSON.parse(readFileSync(IMPORTS, 'utf8')) : { edges: [], npm: {} };
  const unused = readKnip();
  const { ran, sessions } = readCoverage();

  const by = new Map(systems.map((s) => [s.id, []]));
  for (const [f, id] of owner) by.get(id).push(f);

  // system -> system edges (runtime imports only: type-only imports vanish when the code runs)
  const edgeCount = new Map();
  for (const [from, to, flags = ''] of imports.edges) {
    if (flags.includes('t')) continue;
    const a = owner.get(from), b = owner.get(to);
    if (!a || !b || a === b) continue;
    const k = `${a}>${b}`; edgeCount.set(k, (edgeCount.get(k) || 0) + 1);
  }

  for (const s of systems) {
    const fs = by.get(s.id).sort();
    const lineCount = Object.fromEntries(fs.map((f) => [f, lines(f)]));
    const total = fs.reduce((n, f) => n + lineCount[f], 0);
    const ranFiles = fs.filter((f) => ran.has(f));
    const unusedFiles = fs.filter((f) => unused.has(f));
    const unusedLines = unusedFiles.reduce((n, f) => n + lineCount[f], 0);
    const npm = [...new Set(fs.flatMap((f) => imports.npm?.[f] || []))].sort();
    let status;
    if (s.kind === 'external') status = 'blue';
    else if (s.kind === 'planned') status = 'purple';
    else if (ranFiles.length) status = 'green';
    else if (total && unusedLines / total >= GRAY_SHARE) status = 'gray';
    else status = 'yellow';
    s.status = status;
    s.evidence = {
      files: fs.length, lines: total,
      filesRan: ranFiles.length, sessionsSeen: [...new Set(ranFiles.flatMap((f) => [...ran.get(f)]))].sort(),
      knipUnusedFiles: unusedFiles.length, knipUnusedLines: unusedLines,
      entryPoints: fs.filter(isEntry).map((f) => ({ route: route(f), file: f })),
      npmPackages: npm,
      statusReason:
        status === 'blue' ? 'outside service' :
        status === 'green' ? `${ranFiles.length} of ${fs.length} files ran in recorded sessions` :
        status === 'gray' ? `${Math.round((unusedLines / total) * 100)}% of its lines are in files Knip finds unreachable, and none ran` :
        `wired (${fs.length - unusedFiles.length} of ${fs.length} files reachable) but not seen running yet`,
    };
  }
  doc.generated = {
    by: 'node xray/tools/systems.mjs', srcFiles: files.length, assigned: owner.size, unassignedCount: unassigned.length,
    coverageSessions: sessions, importGraph: imports.tool || null, statusRules:
      'blue = external; green = >=1 file ran in a recorded session; gray = >=80% of lines in Knip-unreachable files and nothing ran; yellow = everything else',
  };
  doc.edges = [...edgeCount].map(([k, n]) => { const [from, to] = k.split('>'); return { from, to, imports: n }; })
    .sort((a, b) => b.imports - a.imports || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  doc.unassigned = unassigned;
  return { doc, owner, unassigned, files };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--cruise');
  if (i > 0) writeImports(process.argv[i + 1]);
  const { doc, unassigned, files } = build();
  // Keep the hand-written fields first so the file stays readable.
  doc.systems = doc.systems.map(({ id, name, whatItDoes, kind, status, paths, evidence }) => ({ id, name, whatItDoes, kind, status, paths, evidence }));
  const ordered = { about: doc.about, generated: doc.generated, systems: doc.systems, edges: doc.edges, unassigned: doc.unassigned };
  writeFileSync(SYSTEMS, JSON.stringify(ordered, null, 1) + '\n');
  const counts = {}; for (const s of doc.systems) counts[s.status] = (counts[s.status] || 0) + 1;
  console.log(`${doc.systems.length} systems over ${files.length} src files; unassigned ${unassigned.length}; status ${JSON.stringify(counts)}`);
}
