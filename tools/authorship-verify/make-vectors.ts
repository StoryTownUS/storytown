/* Writes the frozen authorship/v1 test vectors. Run ONCE when the format is frozen:
   node tools/authorship-verify/make-vectors.ts
   Afterwards the test compares fresh output to these files byte for byte; a difference = the format drifted. */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildSample } from './sample.ts';

const out = join(import.meta.dirname, '../../src/lib/authorship/vectors/v1/sample/authorship');
const files = await buildSample();
for (const [path, text] of Object.entries(files)) {
    const full = join(out, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
}
console.log(`wrote ${Object.keys(files).length} files to ${out}`);
