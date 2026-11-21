#!/usr/bin/env node
// X-Ray job 3: where the docs and the hand-written box list disagree with the evidence.
//   node xray/tools/doc-mismatches.mjs     -> xray/reports/doc-mismatches.md
// Reads: src/lib/pipeline-bus.ts (NODE_REGISTRY / WIRE_REGISTRY, as text), every MAP.md, docs/*.md and the
// root *.md files, plus the evidence files (systems.json, imports.json, knip.json, coverage sessions).
// Changes nothing outside xray/reports/.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep, dirname, posix } from 'node:path';
import { ROOT, listSrcFiles, assign } from './systems.mjs';

const rd = (p) => readFileSync(join(ROOT, p), 'utf8');
const files = listSrcFiles();
const fileSet = new Set(files);
const sys = JSON.parse(rd('xray/systems.json'));
const { owner } = assign(files, sys.systems);
const nameOf = Object.fromEntries(sys.systems.map((s) => [s.id, s.name]));
const imports = JSON.parse(rd('xray/reports/imports.json'));
const knip = JSON.parse(rd('xray/reports/knip.json'));
const unused = new Set(knip.issues.filter((i) => (i.files || []).length).map((i) => i.file));
const ran = new Set();
for (const d of existsSync(join(ROOT, 'xray/coverage')) ? readdirSync(join(ROOT, 'xray/coverage')) : []) {
  const p = join(ROOT, 'xray/coverage', d, 'files.json');
  if (existsSync(p)) for (const f of JSON.parse(readFileSync(p, 'utf8')).files) if (f.hit > 0) ran.add(f.path);
}
const evidence = (f) => !fileSet.has(f) ? 'MISSING' : ran.has(f) ? 'ran' : unused.has(f) ? 'Knip: unreachable' : 'wired, not seen running';

// ---------- 1. NODE_REGISTRY ----------
const bus = rd('src/lib/pipeline-bus.ts');
const regText = bus.slice(bus.indexOf('export const NODE_REGISTRY'), bus.indexOf('export const WIRE_REGISTRY'));
const nodes = [];
for (const block of regText.split(/\n {4}\{\n/).slice(1)) {
  const id = (block.match(/^ {8}id: '([^']+)'/m) || [])[1];
  if (!id) continue;
  const name = (block.match(/^ {8}name: '([^']+)'/m) || [])[1] || id;
  const category = (block.match(/^ {8}category: '([^']+)'/m) || [])[1] || '';
  const desc = (block.match(/^ {8}description: '([^']*)'/m) || [])[1] || '';
  const refs = [...new Set([...block.matchAll(/file: '([^']+)'/g)].map((m) => m[1]))];
  const paths = refs.map((r) => (r.startsWith('src/') ? r : `src/${r}`));
  nodes.push({ id, name, category, frozen: /❄|FROZEN|DEPRECATED|REMOVED/.test(desc) || /legacy/i.test(name), paths });
}
const wireText = bus.slice(bus.indexOf('export const WIRE_REGISTRY'));
const wires = [...wireText.matchAll(/\{ from: '([^']+)', to: '([^']+)'/g)].map((m) => ({ from: m[1], to: m[2] }));
const nodeIds = new Set(nodes.map((n) => n.id));
const emitted = new Map();
for (const f of files) {
  if (f === 'src/lib/pipeline-bus.ts' || f.startsWith('src/__tests__/')) continue;
  const t = readFileSync(join(ROOT, f), 'utf8');
  for (const m of t.matchAll(/pipeline(?:Start|Done|Error|Wire)\(\s*['"]([a-z0-9-]+)['"]/g)) (emitted.get(m[1]) ?? emitted.set(m[1], new Set()).get(m[1])).add(f);
}

// ---------- 2. file references in docs ----------
function walkMd(dir, out = []) {
  for (const e of readdirSync(join(ROOT, dir))) {
    if (['node_modules', '.git', '.next', 'xray'].includes(e)) continue;
    const p = posix.join(dir, e), st = statSync(join(ROOT, p));
    if (st.isDirectory()) { if (dir === '.' && !['src', 'docs'].includes(e)) continue; walkMd(p, out); }
    else if (e.endsWith('.md')) out.push(p.replace(/^\.\//, ''));
  }
  return out;
}
const mdFiles = walkMd('.');
const allPaths = new Set(listAll());
function listAll(dir = ROOT, out = []) {
  for (const e of readdirSync(dir)) {
    if (['node_modules', '.git', '.next'].includes(e)) continue;
    const p = join(dir, e), st = statSync(p);
    if (st.isDirectory()) { out.push(relative(ROOT, p).split(sep).join('/') + '/'); listAll(p, out); }
    else out.push(relative(ROOT, p).split(sep).join('/'));
  }
  return out;
}
const baseNames = new Set([...allPaths].filter((p) => !p.endsWith('/')).map((p) => p.split('/').pop()));
const exists = (p) => allPaths.has(p) || allPaths.has(p.replace(/\/$/, '') + '/');
const broken = []; // {doc, ref}
for (const md of mdFiles) {
  const text = rd(md), here = dirname(md);
  const refs = new Set();
  // explicit repo paths: src/..., scripts/..., docs/...
  for (const m of text.matchAll(/(?<![\w/.~-])((?:src|scripts|docs)\/[\w@()[\].\/-]+\.(?:tsx?|jsx?|mjs|css|md|json))/g)) refs.add(m[1]);
  // in a MAP.md, a backticked bare file name means a file in that folder
  // (a bare name counts as found if a file of that name exists anywhere: maps often name a neighbour's file)
  if (md.endsWith('MAP.md')) for (const m of text.matchAll(/`([\w.-]+\.(?:tsx?|jsx?|mjs))`/g)) if (!baseNames.has(m[1])) refs.add(posix.join(here, m[1]));
  for (const r of refs) if (!exists(r)) broken.push({ doc: md, ref: r });
}
const brokenByDoc = new Map();
for (const b of broken) (brokenByDoc.get(b.doc) ?? brokenByDoc.set(b.doc, []).get(b.doc)).push(b.ref);

// ---------- 3. claims tested against the evidence ----------
// 3a. "Every AI call goes through the Studio Bridge route()"
const AI_PKGS = ['openai', '@anthropic-ai/sdk', '@google/genai', '@google/generative-ai', '@fal-ai/client', 'ai', '@ai-sdk/openai', '@ai-sdk/anthropic', '@ai-sdk/google', 'replicate'];
const AI_HOSTS = /api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|fal\.run|queue\.fal\.run|openrouter\.ai\/api|api\.replicate\.com|api\.elevenlabs\.io|api\.runwayml\.com|api\.lumalabs\.ai|api\.minimax/;
const direct = [];
for (const f of files) {
  if (f.startsWith('src/__tests__/') || f.startsWith('src/lib/studio-bridge/')) continue;
  const pk = (imports.npm[f] || []).filter((p) => AI_PKGS.includes(p));
  const t = readFileSync(join(ROOT, f), 'utf8');
  // a provider address only counts when the file also makes web requests (CSP lists and model tables just mention it)
  const host = /\bfetch\s*\(/.test(t) ? (t.match(AI_HOSTS) || [])[0] : undefined;
  if (pk.length || host) direct.push({ f, why: [...pk.map((p) => `imports ${p}`), host ? `calls ${host}` : null].filter(Boolean).join(', ') });
}
// 3b. "Studio is out of the app": live code that still imports the retired Studio / legacy code
const intoLegacy = imports.edges.filter(([a, b, fl = '']) => owner.get(b) === 'legacy' && owner.get(a) && owner.get(a) !== 'legacy' && !fl.includes('t'));
// 3c. "prompt-compiler.ts is LIVE via hooks/use-vpb-generation.ts" (src/engine/MAP.md)
const intoLegacyReachable = intoLegacy.filter(([a]) => !unused.has(a));
const pcEdge = imports.edges.some(([a, b]) => a === 'src/hooks/use-vpb-generation.ts' && b === 'src/engine/prompt-compiler.ts');

// ---------- write ----------
const L = [];
const tick = (b) => (b ? 'agrees' : '**disagrees**');
L.push('# Docs vs evidence (X-Ray job 3)');
L.push('');
L.push('> Where the hand-written descriptions of StoryTown disagree with what the code and the recordings show.');
L.push('> Evidence = the import graph (`reports/imports.json`), Knip (`reports/knip.json`) and recorded sessions');
L.push(`> (${[...new Set([...readdirSync(join(ROOT, 'xray/coverage')).filter((d) => existsSync(join(ROOT, 'xray/coverage', d, 'files.json')))])].join(', ') || 'none'}).`);
L.push('> Only one short session is recorded so far, so "not seen running" is weak evidence. **Nothing here is a reason to delete anything.**');
L.push('> Generated by `node xray/tools/doc-mismatches.mjs`; don\'t edit by hand.');
L.push('');
L.push('## In plain English');
L.push('');
const missingNodes = nodes.filter((n) => n.paths.some((p) => !fileSet.has(p)));
const neverEmitted = nodes.filter((n) => !emitted.has(n.id));
const unknownEmits = [...emitted.keys()].filter((k) => !nodeIds.has(k));
const danglingWires = wires.filter((w) => !nodeIds.has(w.from) || !nodeIds.has(w.to));
L.push(`- The old hand-drawn pipeline map (\`NODE_REGISTRY\` in \`src/lib/pipeline-bus.ts\`) has **${nodes.length} boxes** and **${wires.length} wires**.`);
L.push(`  ${nodes.length - neverEmitted.length} of the boxes are ever reported by the running code; **${neverEmitted.length} never are**. ${missingNodes.length} boxes point at files that no longer exist.`);
L.push(`  It describes a June 2026 "story planner → enricher → shot grammar" pipeline; today's app is organised around the AD, the AI hub, Coverage and the Muybridge canvas, which the old map barely shows.`);
const outsideHub = direct.filter((d) => !['ai-hub', 'ai-providers'].includes(owner.get(d.f)));
L.push(`- **${direct.length} files outside the Studio Bridge folder call AI providers directly** (an AI SDK, or a web request to a provider address), although the house rule says every AI call goes through the Studio Bridge \`route()\`.`);
L.push(`  ${direct.length - outsideHub.length} of them are older routers and adapters inside the AI hub / AI providers systems; **${outsideHub.length} are in other systems** (Muybridge, Lab, Bible, Media vault…). Some may be legitimate (a key check, a media proxy); each one needs a look.`);
L.push(`- ${intoLegacy.length} imports go from other systems into retired code, but only **${intoLegacyReachable.length}** start in a file the app can reach; the rest come from files that are unreachable themselves (dead clusters that reach across system lines).`);
L.push(`- **${broken.length} file references** in ${brokenByDoc.size} docs point at files that don't exist (renamed, moved or never built).`);
L.push('');
L.push('## 1. The hand-written pipeline map (`NODE_REGISTRY`)');
L.push('');
L.push('"Reported" = some code calls `pipelineStart/Done/Error/Wire` with this box\'s id. File evidence is per file the box names.');
L.push('');
L.push('| Box | Kind | Reported by running code? | Files it names → evidence | Our system |');
L.push('|---|---|---|---|---|');
for (const n of nodes) {
  const ev = n.paths.length ? n.paths.map((p) => `\`${p.replace(/^src\//, '')}\` → ${evidence(p)}`).join('<br>') : '(names no file)';
  const systems = [...new Set(n.paths.map((p) => owner.get(p)).filter(Boolean))].map((s) => nameOf[s]).join(', ') || '–';
  const rep = emitted.has(n.id) ? `yes (${[...emitted.get(n.id)].map((f) => `\`${f.replace(/^src\//, '')}\``).join(', ')})` : 'never';
  L.push(`| **${n.name}** (\`${n.id}\`)${n.frozen ? ' ❄︎ marked frozen/legacy' : ''} | ${n.category} | ${rep} | ${ev} | ${systems} |`);
}
L.push('');
if (unknownEmits.length) L.push(`Code reports box ids that are **not** on the map: ${unknownEmits.map((k) => `\`${k}\` (${[...emitted.get(k)].join(', ')})`).join('; ')}.\n`);
L.push(`Wires pointing at boxes that don't exist: ${danglingWires.length ? danglingWires.map((w) => `\`${w.from} → ${w.to}\``).join(', ') : 'none'}.`);
L.push('');
L.push('## 2. Claims in the docs, tested');
L.push('');
L.push('| Claim | Where | Evidence | Verdict |');
L.push('|---|---|---|---|');
L.push(`| Every AI call passes through the Studio Bridge \`route()\` | \`AGENTS.md\`, \`xray/HANDOFF.md\` §6 | ${direct.length} files outside \`src/lib/studio-bridge/\` import an AI SDK or call a provider address (list below) | ${tick(direct.length === 0)} |`);
L.push(`| The Studio is out of the app | \`src/components/MAP.md\`, \`src/app/(studio)/DEPRECATED.md\` | nothing in the retired code ran; ${intoLegacyReachable.length} import(s) from reachable code still lead into it (${intoLegacy.length} counting unreachable callers; list below) | ${intoLegacyReachable.length ? 'mostly (see list)' : 'agrees'} |`);
L.push(`| \`prompt-compiler.ts\` is live via \`hooks/use-vpb-generation.ts\` | \`src/engine/MAP.md\` | import ${pcEdge ? 'exists' : 'not found'}; ${evidence('src/engine/prompt-compiler.ts')} in recorded sessions | ${tick(pcEdge)} (import); runtime not yet seen |`);
L.push(`| \`NODE_REGISTRY\` describes the pipeline | \`src/lib/pipeline-bus.ts\` | ${neverEmitted.length} of ${nodes.length} boxes never reported; ${missingNodes.length} name missing files | **disagrees** (suspect document, as the handoff warned) |`);
L.push('');
L.push('### AI calls outside the Studio Bridge folder');
L.push('');
L.push('| File | System | What it does | Evidence |');
L.push('|---|---|---|---|');
for (const d of direct.sort((a, b) => a.f.localeCompare(b.f))) L.push(`| \`${d.f}\` | ${nameOf[owner.get(d.f)] || '–'} | ${d.why} | ${evidence(d.f)} |`);
L.push('');
L.push('### Live code that imports legacy code');
L.push('');
const il = new Map();
for (const [a, b] of intoLegacy) (il.get(a) ?? il.set(a, []).get(a)).push(b);
for (const [a, bs] of [...il].sort()) L.push(`- \`${a}\` (${nameOf[owner.get(a)]}, ${evidence(a)}) → ${bs.map((b) => `\`${b}\``).join(', ')}`);
L.push('');
L.push('## 3. Docs that point at files that don\'t exist');
L.push('');
L.push('Mostly renames and moves. A wrong path in a `MAP.md` misleads the next person or AI tool, so these are worth fixing in the');
L.push('owning folder\'s map (a `MAP.md` edit, allowed on this branch). Old `WORK_ORDER_*` / `handoff*` files are history, not truth.');
L.push('');
const docsSorted = [...brokenByDoc].sort((a, b) => (b[0].endsWith('MAP.md') - a[0].endsWith('MAP.md')) || b[1].length - a[1].length);
L.push('| Doc | Missing references |');
L.push('|---|---|');
for (const [doc, refs] of docsSorted) L.push(`| \`${doc}\` | ${refs.length}: ${refs.slice(0, 6).map((r) => `\`${r}\``).join(', ')}${refs.length > 6 ? ', …' : ''} |`);
L.push('');
writeFileSync(join(ROOT, 'xray/reports/doc-mismatches.md'), L.join('\n'));
console.log(`doc-mismatches.md: ${nodes.length} boxes (${neverEmitted.length} never reported, ${missingNodes.length} missing files), ${direct.length} direct AI callers, ${intoLegacy.length} live→legacy imports, ${broken.length} broken doc refs in ${brokenByDoc.size} docs`);
