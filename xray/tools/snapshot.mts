// X-Ray: freeze the map + its evidence into xray/snapshot.json, the copy the LIVE site shows in the
// /observability X-Ray tab (the live site can only read files shipped with a release; it can't record).
//   node --experimental-strip-types xray/tools/snapshot.mts          (Node >= 22.6)
// Run it after any change to the evidence (a new session, trace, Knip or systems run) and commit the result.
// A developer's computer (`npm run dev`) always reads the evidence files directly, so it never needs this.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadXRayData } from '../../src/lib/xray/xray-data.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const data = loadXRayData(root);
if (data.problems.length) { console.error(`snapshot: refusing to freeze a map with problems: ${data.problems.join(' ')}`); process.exit(1); }
data.generatedAt = new Date().toISOString();
writeFileSync(join(root, 'xray', 'snapshot.json'), JSON.stringify(data) + '\n');
const files = data.systems.reduce((n, s) => n + s.files.length, 0);
console.log(`wrote xray/snapshot.json: ${data.systems.length} systems, ${files} files, ${data.coverageSessions.length} sessions, ${data.traces.length} traces`);
