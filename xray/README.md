# X-Ray: rulebook

**Read this before touching anything X-Ray related.** It is the single source of the rules for people and AI tools
alike. **Full briefing (why, the job specs and checks, setup, keys): [`HANDOFF.md`](HANDOFF.md).**
(Formerly "Architecture Observatory", branch `observatory`; renamed 2026-11-06.)

**The one question:** *When I actually use StoryTown, what code wakes up, and where does the request go?*
**Owner:** Alejandro. He approves anything outside these rules.

## 0. Start of EVERY session: sync from main first
```
git checkout xray && git fetch origin --prune && git pull --no-edit origin xray
git merge --no-edit origin/main && npm ci && npx tsc --noEmit
```
- Always build on the latest code merged on `main`, never a stale branch. The GitHub robot `sync-xray.yml` also merges
  `main` into `xray` after every release. It's a safety net; this step is still the rule.
- On a conflict, main's side wins; re-add only your tracker line. Changes flow `main → xray` only.

## 1. Hard rules (diagnostic phase)
- **Never delete, move, rename or broadly refactor existing code** without Alejandro's explicit OK.
- **Gray ("looks unused") is a label, never an action.**
- **Don't trust docs or filenames.** Verify from imports, call sites and runtime behaviour. The hand-written
  `NODE_REGISTRY` in `src/lib/pipeline-bus.ts` is a suspect, not truth.
- **Reuse `src/lib/pipeline-bus.ts`**; never build a second event system.
- **Collapse the app into ~15–25 systems**; drill down to files on demand.
- **Admins only (changed 2026-11-07).** The live product is the X-Ray tab of `/observability`, server-checked for
  `XRAY_VIEWERS` (`src/lib/admin-accounts.ts`); everyone else gets a plain 404. Everything else the X-Ray adds
  (`/dev/xray`, the trace route, the markers) stays developer-only: `if (process.env.NODE_ENV !== 'development') notFound();`.
- **The live site only READS what ships with a release, and never records.** Recording (coverage sessions, traces) stays
  on a developer's computer; commit the evidence, refresh `xray/snapshot.json`, and the next release updates the
  live map. The live site must never record real users. Prove live behaviour with `next build && next start`.
- **Loud errors.** If the map's data can't load, say why on screen; never show an empty map that looks fine.
- **Traces never contain keys.** Text is stored only as a ≤120-char summary plus its length. Never read AI keys from
  `process.env`; never commit `.env.local`.

### Owner decisions since the brief
- **2026-11-07 — the X-Ray goes online, for viewers only.** Alejandro: the map is also an X-Ray tab inside
  `/observability`, visible on the live site to `XRAY_VIEWERS` (`src/lib/admin-accounts.ts`: the admins + Michael),
  server-checked; everyone else gets a plain 404. The tab's slot (page, route, access list) is his; the X-Ray owns
  only `src/components/xray/XRayTab.tsx` and `src/lib/xray/tab-data.ts`. The live site shows the snapshot shipped
  with each release (`xray/snapshot.json`); **recording stays on a developer's computer** and the markers stay
  dev-only. It reaches the live site only when Alejandro says ship.
- **2026-11-07 — job 5 markers approved** (9 spots, `xray/reports/job5-tracker-spots.md`).

## 2. Hands off: the owner's `/observability` page
It's a different thing (the owner's live business dashboard), and he's actively working on it. **Read-only for X-Ray
work: no edits, no tracker lines, no DB writes.** That covers `src/app/observability/**`,
`src/app/api/observability/**`, `src/lib/observability/**`, the guest-pass files, `src/lib/studio-bridge/proofs.ts`,
`supabase/migrations/**` and their tests. Full list: `HANDOFF.md` §3.

## 3. Where you may work
- **Owned:** `xray/`, `src/app/dev/xray/`, `src/components/xray/`, `src/lib/xray/`.
- **Elsewhere:** only `MAP.md` files and the owner-approved one-line trackers.
- **Boundary check before every commit:** it must print nothing but approved tracker lines:
  `git diff origin/main --stat -- src supabase ':!src/app/dev/xray' ':!src/components/xray' ':!src/lib/xray' ':!**/MAP.md'`
- **No new `package.json` dependencies**: use `npx <tool>@<version>`.
- **Never push to `main`.** Open a draft PR `xray → main` for visibility only.

## 4. Every job
1. Do §0.
2. Read the `MAP.md` of the folders you'll touch.
3. Do the job.
4. Run its check + `npx tsc --noEmit` + the boundary check.
5. Update the maps, commit on `xray`, and report to Alejandro (done, check result, commit, surprises, spend).
6. If the same thing fails 3× in a row: commit what you have, write the error down, and stop and ask. Never loop
   retrying, because it burns paid AI credit.

## 5. Colours
Green = seen running · Yellow = wired, not seen yet · Gray = looks unused (label only) · Blue = outside service ·
Purple = planned research (out of scope for now).

## 6. Machine notes: the owner's own computer only (others ignore this)
- Worktree `~/GitHub/st-xray`, its own `node_modules` (`npm ci --ignore-scripts`; Turbopack rejects a symlinked one).
  `.env.local` is a symlink to the main checkout's. The main app stays on :3000 from `~/GitHub/story-town`.
- Optional second copy on :3100: `systemd-run --user --unit=storytown-xray --working-directory=$HOME/GitHub/st-xray /usr/sbin/bash -lc 'exec npx next dev -H 0.0.0.0 -p 3100 >> /tmp/storytown-xray.log 2>&1'`
- The in-house bot `observatorydev` (if used) follows this same file.
