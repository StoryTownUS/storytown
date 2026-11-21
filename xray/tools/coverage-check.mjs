#!/usr/bin/env node
// X-Ray job 2 check: a recorded session must show >0 src/ files that ran, including src/app/layout.tsx.
//   node xray/tools/coverage-check.mjs xray/coverage/<session>/files.json
import { readFileSync } from 'node:fs';

const path = process.argv[2];
if (!path) { console.error('usage: node xray/tools/coverage-check.mjs <files.json>'); process.exit(2); }
const r = JSON.parse(readFileSync(path, 'utf8'));
const ran = r.files.filter((f) => f.hit > 0);
const layout = r.files.find((f) => f.path === 'src/app/layout.tsx');
const fails = [];
if (!ran.length) fails.push('no src/ file ran');
if (!ran.every((f) => f.path.startsWith('src/'))) fails.push('a non-src path is marked as ran');
if (!layout || !(layout.hit > 0)) fails.push('src/app/layout.tsx did not run');
if (ran.some((f) => f.hit > f.total)) fails.push('a file has more lines ran than lines');
if (fails.length) { for (const f of fails) console.error(`FAIL: ${f}`); process.exit(1); }
const by = (side) => ran.filter((f) => f.sides.includes(side)).length;
console.log(`OK: ${ran.length} src files ran (browser ${by('browser')}, server ${by('server')}); src/app/layout.tsx ran ${layout.hit}/${layout.total} lines`);
