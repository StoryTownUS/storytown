#!/usr/bin/env node
// X-Ray job 5 check: a recorded "talk to AD" trace passes the approved markers in the expected order.
//   node xray/tools/trace-check.mjs xray/traces/<timestamp>-talk-to-ad.json
// Expected (job 5, xray/reports/job5-tracker-spots.md): Message reached the AD → Context assembled → Provider chosen
// → Model replied → Reply read. Later steps (Tool ran, Project saved, Media saved, Decision recorded) are reported
// when present; they depend on what the AD decided to do.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('usage: node xray/tools/trace-check.mjs <trace.json>'); process.exit(2); }
const t = JSON.parse(readFileSync(file, 'utf8'));
const REQUIRED = ['Message reached the AD', 'Context assembled', 'Provider chosen', 'Model replied', 'Reply read'];
const OPTIONAL = ['Tool ran', 'Project saved', 'Media saved to the Bin', 'Decision recorded'];
const names = t.events.map((e) => e.nodeName);
let at = -1; const missing = [];
for (const step of REQUIRED) {
  const i = names.indexOf(step, at + 1);
  if (i < 0) missing.push(step); else at = i;
}
console.log(`${t.name}: ${t.eventCount} events`);
for (const e of t.events) console.log(`  ${String(e.seq).padStart(3)}  +${String(e.t).padStart(6)} ms  ${e.nodeId.padEnd(20)} ${e.nodeName}`);
const extra = OPTIONAL.filter((s) => names.includes(s));
if (missing.length) { console.error(`FAIL: missing or out of order: ${missing.join(', ')}`); process.exit(1); }
console.log(`OK: ${REQUIRED.join(' → ')} in order${extra.length ? `; also seen: ${extra.join(', ')}` : ''}.`);
