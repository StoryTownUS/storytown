# Documentation

- `training/REFERENCES.md` — Training Studio credits: Lightricks LTX-2 / LTX Trainer (Apache-2.0: trainer, configs, captioner, dataset rules, resume) and Ostris AI Toolkit (MIT: studio UI ideas only). Lock `train-safe-lock.test.ts`.
- `model-names.md` — every model the director can pick: name before → maker's documented name → maker's page → status (active / deprecated / retired, maker's date + replacement). The lock `model-names-docs-lock.test.ts` READS this table: a rename is this row + the manifest together.
- Other topical documentation is grouped in the corresponding subfolders; see each subfolder's own MAP.md.

## Traps
- History changes stay on the draft PR; this documentation does not authorize merging or production deployment.
- Search metadata must reflect visible content; do not invent publication dates or app dependencies.
- Keep gratitude and human history central rather than selecting topics merely for search traffic.
