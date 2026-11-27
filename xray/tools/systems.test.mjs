// X-Ray job 3 check:  node --test xray/tools/systems.test.mjs
// Every src file belongs to exactly one system or is listed in unassigned[]; every system has >=1 path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, STATUSES, listSrcFiles, matchesFor, assign } from './systems.mjs';

const doc = JSON.parse(readFileSync(join(ROOT, 'xray/systems.json'), 'utf8'));
const systems = doc.systems;
const files = listSrcFiles();

test('15 to 25 systems, unique ids, required fields', () => {
  assert.ok(systems.length >= 15 && systems.length <= 25, `${systems.length} systems`);
  assert.equal(new Set(systems.map((s) => s.id)).size, systems.length, 'duplicate system id');
  for (const s of systems) {
    for (const k of ['id', 'name', 'whatItDoes', 'kind', 'status']) assert.ok(s[k], `${s.id}: missing ${k}`);
    assert.ok(['app', 'external', 'planned'].includes(s.kind), `${s.id}: kind ${s.kind}`);
    assert.ok(STATUSES.includes(s.status), `${s.id}: status ${s.status}`);
  }
});

test('every system has at least one path, and every path matches a real src file', () => {
  for (const s of systems) {
    assert.ok(Array.isArray(s.paths) && s.paths.length >= 1, `${s.id} has no paths`);
    for (const p of s.paths) assert.ok(files.some((f) => f.startsWith(p)), `${s.id}: path ${p} matches no file`);
  }
});

test('no path is listed twice', () => {
  const seen = new Map();
  for (const s of systems) for (const p of s.paths) {
    assert.ok(!seen.has(p), `${p} is in both ${seen.get(p)} and ${s.id}`);
    seen.set(p, s.id);
  }
});

test('every src file belongs to exactly one system or is in unassigned[]', () => {
  const { owner, unassigned, ties } = assign(files, systems);
  assert.deepEqual(ties, [], 'a file is claimed by two systems with equally specific paths');
  for (const f of files) {
    const m = matchesFor(f, systems);
    if (m.length) assert.equal(owner.get(f), m[0].id, f);
  }
  assert.equal(owner.size + unassigned.length, files.length);
  assert.deepEqual([...doc.unassigned].sort(), [...unassigned].sort(), 'systems.json unassigned[] is stale: run node xray/tools/systems.mjs');
  console.log(`  ${files.length} src files: ${owner.size} in systems, ${unassigned.length} unassigned ` +
    `(${unassigned.filter((f) => f.startsWith('src/__tests__/')).length} of them tests)`);
});

test('evidence counts add up', () => {
  const total = systems.reduce((n, s) => n + s.evidence.files, 0);
  assert.equal(total + doc.unassigned.length, files.length);
  for (const s of systems) {
    if (s.kind === 'external') assert.equal(s.status, 'blue', s.id);
    if (s.status === 'green') assert.ok(s.evidence.filesRan > 0, `${s.id} green without runtime evidence`);
    if (s.evidence.filesRan > 0 && s.kind === 'app') assert.equal(s.status, 'green', `${s.id} ran but is ${s.status}`);
  }
});
