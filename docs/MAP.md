# Documentation

- `training/REFERENCES.md` — Training Studio credits: Lightricks LTX-2 / LTX Trainer (Apache-2.0: trainer, configs, captioner, dataset rules, resume) and Ostris AI Toolkit (MIT: studio UI ideas only). Lock `train-safe-lock.test.ts`.
- `usage-recording.md` — every door that writes a Settings → Usage cost row (server + browser), what Usage reads, and where a failure goes (retry, Bell, server + browser outbox). Lock `cost-records-never-vanish.test.ts`.
- `model-names.md` — every model the director can pick: name before → maker's documented name → maker's page → status (active / deprecated / retired, maker's date + replacement). The lock `model-names-docs-lock.test.ts` READS this table: a rename is this row + the manifest together.
- `ai/credit-switch-doors.md` — every route that runs a text / picture-reading AI: its client, picked-by-name or Auto, and what it said when out of credit before ai-switch-offer (2026-11-29). The lock `ai-switch-offer-lock.test.ts` READS it: a new LLM route must be listed here.
- `observability-buttons.md` — every clickable on /observability: what it should do, what the code does, the test that proves it, verdict (obs-buttons, 2026-12-01). Tests `observability-buttons(-routes).test.*`.
- Other topical documentation is grouped in the corresponding subfolders; see each subfolder's own MAP.md.

## Traps
- History changes stay on the draft PR; this documentation does not authorize merging or production deployment.
- Search metadata must reflect visible content; do not invent publication dates or app dependencies.
- Keep gratitude and human history central rather than selecting topics merely for search traffic.
