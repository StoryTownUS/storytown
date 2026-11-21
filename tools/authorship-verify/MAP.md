# tools/authorship-verify — the open verification tool (authorship/v1)

The FAQ's "open verification tool we will publish". Checks a Story Town record with zero calls to storytown.us.

- `cli.ts` — `node tools/authorship-verify/cli.ts <project.storytown | folder> [--json]`. Exit 0 = checks out,
  1 = failed (prints code, file, line), 2 = couldn't read. Same `verifyRecord` as the app (`src/lib/authorship/`).
- `files.ts` — reads `authorship/` from a `.storytown` ZIP or a folder.
- `sample.ts` — deterministic sample record with TEST keys (never for real records).
- `make-vectors.ts` — writes the frozen vectors to `src/lib/authorship/vectors/v1/sample/`. Run only for a new format version.
- `package.json` — `type: module` so plain `node` runs the `.ts` files (Node ≥ 23.6 strips types).

## Traps
- Needs Node ≥ 23.6 (built-in type stripping). A published standalone build comes with Phase 4.
