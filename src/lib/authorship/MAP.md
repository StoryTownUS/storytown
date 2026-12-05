# src/lib/authorship — proof of authorship core (`authorship/v1`)

Spec (the contract): `docs/design/authorship-ledger-v1.md`. **The v1 format is FROZEN** (owner OK 2026-11-04): a v1
record must verify forever. Any new field or rule = `authorship/v2` + a verifier that still reads v1.

Pure TypeScript: no React, no stores, no network, no `process.env`. The same files run in the app, in vitest and in
the open CLI (`tools/authorship-verify/`, run by plain `node`), so **relative imports end in `.ts`** (tsconfig
`allowImportingTsExtensions`) and Node-unsupported TS (enums, namespaces, parameter properties) is not allowed here.

## Files
- `types.ts` — entry, seal, key file and signer types; `V1`; record-own types (`chain.start`, `key.added`, `key.retired`).
- `encoding.ts` — UTF-8, STRICT base64url (rejects any non-canonical encoding), `sha256:` tagging, random bytes.
- `canonical.ts` — RFC 8785 via `canonicalize`; v1 forbids non-integer numbers.
- `commit.ts` — salted fingerprints `sha256(salt‖value)`; text NFC-normalised; disclosure check.
- `shape.ts` — exact field checks for entries/seals (extra or missing field = error).
- `keys.ts` — key id (JWK thumbprint), ES256 verify (`@noble/curves`, accepts high-S from WebCrypto), the browser
  device key (`createDeviceKey`, private half non-extractable), test-only `secretKeySigner`.
- `chain.ts` — `nextEntry`, `startChain` (chain.start + key.added), `entryHash`, `entryLine`.
- `seal.ts` — seal statement, `sealHead` (throws on failure → caller sends it to the Bell), witness/OTS byte helpers.
- `verify.ts` — `verifyRecord(files)` → report with error codes (`E_*`) and notes (`W_*`). Zero network.
- `vectors/v1/sample/` — FROZEN test vectors (made by `tools/authorship-verify/make-vectors.ts`; never regenerate
  unless the format version changes). Test: `src/__tests__/authorship-v1.test.ts`.

## app/ — the record inside the app (Phase 1; browser only, may use IndexedDB/Web Locks)
- `app/store.ts` — IndexedDB `u:<uid>:storytown-authorship`: chains, entries (`[chain,seq]`), seals, salts (private),
  keys, device key (CryptoKeyPair, non-extractable), outbox (fingerprints for the server log). Entries/seals use
  `add` only: an existing key is an error, never an overwrite. Kept OUT of `project_data` (cloud = newest wins).
- `app/keeper.ts` — `RecordKeeper` / `getKeeper(uid)`: `record()` (never throws: failure → Bell, returns null),
  KR-1 (2026-11-17): a `cause` that is not an earlier entry of THIS chain is written as no cause (console warn), never a failed write; a failed write = AMBER Bell. `app/actor.ts` `setLastAsk(seq, projectId)` / `lastAskSeq(projectId)`: an ask is a cause only in its own project (capture `cause(projectId)`).
  `seal()` (export: once per head; session_end: once a day, only after new work; failure → Bell AND throws),
  `files()` / `saltsFile()` / `check()` / `merge()` (checked first; a chain may only grow, a fork = loud conflict).
  Test: `src/__tests__/authorship-keeper.test.ts` (fake-indexeddb).
- `app/capture.ts` — `Capture`: the live app → record entries, by id, grouped one per item per 60 s pause
  (`group`), picks/adds/removes at once (`emit`). `projectChanged` (Write/Visualize/Bible; skipped when updatedAt
  didn't move), `scriptChanged`, `askedAd`, `aiReceived`, and Muybridge: `muybridgeChanged(pid, muybridgeCut, own)` /
  `muybridgeOpened` (`mbSnapshot`: clips by clip id, track by `tracks[trackIndex].id`, take = `<assetId>@<createdAt>`,
  shot cards = `segments` by id) → `muybridge.*` types (list in the ledger doc, Nov 9 note). Test:
  `authorship-capture.test.ts`, `authorship-muybridge.test.ts` (incl. the open CLI on a written record).
- `app/muybridge-steps.ts` `recordShotRelinked(pid, shotId, clipId)` — `muybridge.shot_relinked` (refs shot + clip, ids only), written by
  the relink door itself: the capture diff skips a card that just got its clip (a heal does that too). Never throws.
- `app/export-door.ts` `recordExport` — `finish.exported` (fp of the file's SHA-256) for every single-file
  `saveExport`, BEFORE the export seal. Batch zips are not recorded per file. Test: `authorship-export-record.test.ts`.
- `app/sender.ts` `sendOutbox` — the outbox → POST `/api/authorship/log`. `keeper.outbox()` returns each row WITH its
  entry; `app/step-row.ts` `stepRowOf(entry)` is THE one place deciding what else leaves. **What leaves the device
  now** (ONE RECORD step 2, migration 024): per decision, its fingerprint (`hash`, chain, seq, project id) plus a
  words-free step — `step` (type, must match `^[a-z]+\.[a-z_]+$`), `by_actor` (you/ad), `step_refs` (`[{role,id}]`
  only, ≤16; an id leaves only if opaque + has a digit + not `auto-…`), `device_at` (entry.at), `provider`/`model`
  (plain short names). Never the `c` fingerprints, words, prompts, pictures or names. The route re-checks every field
  with `cleanStepRow` (not exactly clean → null) and, if the database still refuses the detail, logs the fingerprints
  without it + `stepError` → one Bell warning. Steps before Nov 10 2026 have no detail (rows are never updated).
  Test: `authorship-step-row.test.ts` (every type, real Capture + keeper), `authorship-server-log.test.ts`.
- Only SEALED decisions (or ones already in the server log) are protected: the newest unsealed line can be changed
  without a trace. That is why export seals first and the outbox sends fingerprints soon.

- `app/notice.ts` — Phase 4 step 2: the plain copyright notice INSIDE an exported file (`addNotice(bytes, facts)`):
  "© <year> <credit> · All rights reserved" + creator + Made with Story Town + proof link (+ seal fingerprint, IPTC
  digital-source type) as XMP + EXIF/PNG text (png, jpeg, webp) or iTunes tags + XMP box (mp4, mov). Pure byte edits:
  picture/sound data never re-encoded; MP4 chunk offsets re-pointed by the shift of the box that holds them. Refuses
  (NoticeError `conflict`) a file carrying someone else's rights notice; replaces its own on re-export. Runs BEFORE
  Content Credentials are signed. Test: `src/__tests__/authorship-notice.test.ts` (fixtures `fixtures/notice/`).
- `app/stamp.ts` — Phase 4 step 3: THE export door `stampExport(input, deps)`: seal (reason export) → notice →
  Content Credentials (injected signer). Never throws, never blocks the save; returns `saved` bytes + `carries`
  ('stamped' | 'noticed' | 'original') + `reason`, and rings the Bell in plain words for every missing layer (not for
  formats that can't carry it). A file with its maker's credential is saved ORIGINAL unless ours is signed; someone
  else's notice is never overwritten. Pure (deps injected). Test: `src/__tests__/authorship-stamp.test.ts`.
- `app/export-door.ts` — the app binding: `stampBlob(blob, {projectId, title, digitalSource})` / `stampBytes` with the
  real credit, `keeper.seal` (or `latestSeal` when nothing new), the Bell (one per message per 30 s for batches) and
  `setCredentialSigner` (step 4 sets it). Export buttons AND AD tools call `stampBlob` (one action, two doors).

## Connections
- `app/source-type.ts` — Phase 4 step 5: `digitalSourceForAsset(asset, findById)` / `digitalSourceForFilm(clips, find)`
  = THE rule for what made an export (AI / composite with AI / unknown). Never guesses: unknown → the credential only
  says "opened + notice" on the file's own original (manifest `opensOriginal`). Export buttons pass its answer to
  `stampBlob({digitalSource})`. Test: `authorship-source-type.test.ts`.
- `app/export-door.ts` `saveExport(blob, name, {binAssetId | digitalSource})` = THE save step for every export
  button (notice + credential + true extension `nameForBytes` + download); `stampForZip` for batch zips. Never throws
  on a stamp failure (saves + Bell). Proven in the browser Nov 5 (jpg named .png → .jpg, Valid).
- `c2pa/` — Phase 4 step 4, Content Credentials. `manifest.ts` = THE manifest (storyi + `C2PA_SPEC_VERSION` '2.2',
  `allActionsIncluded:false`, created+digitalSourceType or opened→parent ingredient, notice = `c2pa.edited.metadata`,
  CreativeWork author/copyright, `us.storytown.authorship` sealHead) — written to Conformance v0.2 rules, change with care.
  `browser-signer.ts` = c2pa-web (WASM, served from `/c2pa/c2pa.wasm`, copied by `scripts/copy-c2pa-wasm.mjs` on
  postinstall, gitignored) builds + hashes IN the browser; only the claim goes to `/api/authorship/claim-sign`.
  `cose.ts` = COSE_Sign1 (ES256, x5chain, detached, padded to EXACTLY the reserve size) + `loadClaimSigner` (proves
  key↔cert). `cbor.ts` = minimal CBOR. Server env: `AUTHORSHIP_C2PA_KEY` (PKCS#8) + `AUTHORSHIP_C2PA_CERTS` (chain,
  leaf first); missing → 503 → file keeps the notice, Bell says so. Test: `authorship-c2pa.test.ts` (fixtures
  `fixtures/c2pa/TEST-ONLY-*`, a throwaway test CA — never a real key).
  Pitfalls: c2pa-web's Signer has no certs → it MUST return full COSE (proven); a COSE of any size other than the
  reserve breaks the file's hashes; `c2pa.opened` needs `parameters.ingredientIds` or c2pa-rs refuses to sign;
  c2pa-web limit ~2 GB per file.
- Phase 1 (not built): the app's writer (IndexedDB per project, Web Locks, `.storytown` ZIP `authorship/`, cloud save)
  calls `nextEntry`/`sealHead`. Feeds: `directing-signals.ts`, `stores/decision-store.ts`, project-store actions,
  Studio Bridge receipts.

## Traps
- rec-never-silent (2026-12-01): `/api/authorship/*` answer 503 `{offline:true}` when the server can't reach sign-in
  (`lib/sign-in-check.ts`); `sender.ts` reads that as 'offline' (outbox kept, no "not set up" line). A plain 503 is still "not set up".
- A server write to `authorship_chains` must be conditional on the `updated_at` it read (the author's browser may push
  in between) and send only `seals` + `ots`; a calendar error on one stamp is counted, never a stop.
- Personal mode: export-door passes no Content Credentials signer (our server signs them) → stamp.ts's "without
  Content Credentials (not set up yet)" Bell; credit.ts keeps the credit in localStorage (`storytown-personal-credit`), else the Story Town account's name (lib/personal-account). With that account the log + witness go to the live server (forwarded by this copy's routes).
- A `cause` is a seq of the SAME chain: the AD's last ask from project A used as cause in project B's chain (an import into a new project) made "bad entry: cause" (Klotho KR-1). Pass the project to `lastAskSeq`.
- A card that GOT its clip is never a diff decision (the load heal does it) — a door that decides it records its own step (`muybridge-steps.ts`).
- A ref `id` is NOT always opaque: auto-extracted Bible ids are `auto-<character name>` (project-store). Anything new
  that leaves the device goes through `step-row.ts`, never straight from an entry.
- Muybridge `by:"ad"`: the editor's own save is debounced (500 ms) and would land after the AD's tool ended → "you".
  `MuybridgeAutosave` saves at `beforeADWorkEnds` (ad-recorder.ts), so the change is diffed while `isADWorking()`.
- Never put a take's `settings` in a ref or provider beyond `Model`: it holds the plain prompt.
- A witness signature is NOT repeatable (server clock + random ECDSA nonce): asking twice gives two valid but different
  witnesses, and v1 says a witness never changes. Only the route's stored first witness may be handed out.
- Never pass `upgradeSeal` a seal you built from an older read and expect its witness/ots to be written as-is: only
  receipts are ADDED onto the stored seal (Nov 13: two tabs undid each other → "the witness changed" Bell storm).
- Never relax the verifier to make a test pass: every byte of a chain/seals/keys file must matter (the tamper loop
  in the test flips each one).
- A file must end with exactly one line break; lines must be byte-identical to their JCS form.
- The creator's signature covers the seal STATEMENT only; witness and OTS receipts are checked on their own.
- Salts (`salts.jsonl`) are private: never put them in an entry or in a shared proof package.
- Notice in video: don't remux with mediabunny `Conversion` to add tags — in Node it silently DROPS the AAC track
  (`undecodable_source_codec`). `notice.ts` edits the boxes in place instead.
- A file that arrived with its maker's Content Credentials (Google's AI pictures do) reads "Invalid" in any C2PA
  viewer after ANY byte edit, our notice included. Never ship a noticed file without our own credential that keeps
  the original as an ingredient (`hadContentCredentials` tells the caller).

- `upgrade.ts` — the ONE seal-upgrade rule (Phase 2): statement + sig never change; witness null → set once; Bitcoin receipts
  only added, pending → anchored, never back. Used by `keeper.upgradeSeal` / `merge` (`sealsUpgraded`) and mirrored in SQL by
  migration 014 (`authorship_seals_upgrade_ok`). `keeper.sealsToUpgrade(projectId)` = this browser's seals still missing a receipt.
  `keeper.upgradeSeal(seal, proof?)` reads only statement+sig, the witness and the proof, and applies them ONTO THE STORED
  seal under the cross-tab lock (witness: stored one wins; proof: joined with the stored proof, receipts read off it) —
  a caller's older copy can't undo another tab's receipt. Refusals ring the Bell once per seal+reason per session.
  Merge meeting two DIFFERENT valid witnesses (old data): from the cloud and not yet shared → take the cloud's; shared
  (`files(pid,'share')` marks SealRow.shared) → keep its own, one warning, `cloudWitness` remembered so
  `files(pid,'cloud')` pushes the cloud's. Lock: `authorship-seal-witness-lock.test.ts`.
- `ots/` — our own OpenTimestamps (Bitcoin stamp) client, Phase 2 step 2. `format.ts` reads/writes `.ots` byte-compatible
  with the reference client; `calendar.ts` `stamp()` (blinded digest → ≥2 DISTINCT calendars, receipts name the calendar
  written in the proof, e.g. alice.btc.calendar…, not the pool) and `upgrade()` (pending 404/CORS-blocked = waiting; broken
  reply = throws); `check.ts` `checkOts()` (does the proof belong to this seal) + `bitcoinClaims()`/`matchesBlockMerkleRoot()`
  (block header from a source the CHECKER picks). Vectors: `vectors/ots/` (official samples + real Nov 4 stamps; never regenerate).
- `server-upgrade.ts` — server-ots-upgrade (2026-11-21): `upgradeRow(cloudRow, {fetch, limit})` = the browser's Bitcoin
  step on a cloud chain row: existing `upgrade()` on the stored `.ots`, receipts read off the proof, `sealUpgradeProblem`;
  changes ONLY that seal's line + its proof (else byte-identical), one stamp's error → `errors`, never throws. Pure.
  Used by `src/app/api/authorship/upgrade-stamps/run.ts` (Vercel Cron daily, `CRON_SECRET`, or the owner; counts →
  `authorship_stamp_runs`, migration 030 → Observatory Authorship tab). The browser picks the receipts up through the
  normal cloud merge; `syncWithCloud` retries a refused push once after a pull (a stale tab's older seal). Personal
  mode never reaches it (no cloud copy) — the browser pass stays. Test: `authorship-server-upgrade.test.ts`.
- `witness.ts` — Story Town witness (Phase 2 step 4): `STORYTOWN_WITNESS_KEYS` = the PUBLISHED public keys (only
  ever added), `witnessProblem()`, `witnessKeysFile()`. The checker (verify.ts) and keeper trust ONLY these keys,
  never a key shipped inside a file. Server route `src/app/api/authorship/witness/route.ts` signs with env
  `AUTHORSHIP_WITNESS_KEY` (private JWK; must match the published key or it refuses) after checking the device
  signature and that the sealed decision is in this account's fingerprint log. ONE witness per account+seal forever:
  stored first in `authorship_witnesses` (migration 026; else the cloud seal copy's, else a fresh signature), insert-
  if-absent then read back, so every later or simultaneous ask gets the same one (table missing → 503, app waits). App side: `app/witness.ts`
  (`witnessSeals`, quiet retry, Bell when late or refused), run before the Bitcoin pass in the capture hook.
- `ots/headers.ts` — Bitcoin block check (Phase 2 step 5): `checkBlocks(claims, sources, fetch)` asks block
  sources THE CHECKER picks (Esplora API: mempool.space/api, blockstream.info/api, own node) whether block N has
  the proof's merkle root. All must agree; no answer = "couldn't check", never a pass. verify.ts now reads every
  `.ots` offline (right seal, receipts == proof, `report.bitcoin` lists the blocks; W_BLOCK_NOT_CHECKED until a
  source is asked). CLI: `--headers <url>` (repeatable); exit 2 if a source couldn't answer.
- `app/flash.ts` + `src/components/authorship/BitcoinFlash.tsx` — the ₿ MOMENT next to the project name (owner,
  Nov 5 2026: never a permanent badge). Grey when a seal heads to Bitcoin, orange when Bitcoin confirms (+ one Bell
  line "Your work was sealed in Bitcoin ₿"), fades after `FLASH_MS` (90 s; hover holds it). Hover text
  `BITCOIN_EXPLAINED` (one place). Permanent home: Settings → Authorship "Seals" list (`status.ts` `sealList`).
- `reveal.ts` — Phase 3 step 1: the creator's CLAIM (`finish.claimed`, fingerprint of JCS{name,title}, sealed like any
  decision) + `revealed.jsonl` (content + salt of the fingerprints the creator chose to show; each must match →
  else `E_REVEAL`). `verifyRecord` → `report.claim` / `report.revealed`. Keeper: `claim(projectId, name, title)` makes
  a fresh claim per proof package. Shown as "claimed and signed by the creator", never proven identity.
- `app/proof.ts` (+ `proof-art.ts`, `credit.ts`) — Phase 3 step 2: PROOF PACKAGE. `makeProofPackage` = fresh signed
  claim (credit + title) → witness/Bitcoin pass → record WITHOUT salts + `revealed.jsonl` under `authorship/` (the
  open checker reads the zip as-is) + certificate.pdf + credit-card.png (4:5) + end-card.png (16:9) + README.
  Facts come from the CHECKER's report, never app state; no AD split in public views (owner). Art is canvas (any
  script/₿ works) → PDF via jsPDF. Credit = Settings → Authorship "Credit as" (`user_metadata.credit_name`, default
  account name, never the email). App door: `makeProofForProject` in `src/hooks/use-authorship-capture.ts`.
- `words.ts` + `src/app/landing/verify/` — Phase 3 step 3: storytown.us/verify (public, in middleware PUBLIC_PAGES).
  Drop a proof package or .storytown → `readRecordFromZip` → `verifyRecord` → `checkBlocks` against mempool.space +
  blockstream.info FROM THE VISITOR'S BROWSER (CORS *) → `verdictWords` (plain lines, no AD split; a failed record
  never repeats its claimed name/title). Nothing uploaded. Live-test tip: CDP DOM.setFileInputFiles must use a file
  in ~/Downloads — a file under a hidden folder (~/.hermes/...) freezes the tab.
