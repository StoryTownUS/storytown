#!/usr/bin/env node
/* GUARD Q1 (owner 2026-11-18) — the go-live gate. Before any live deploy:
     npm run deploy:gate -- <sha>
   Reads GitHub's check results for that commit (via the logged-in `gh` CLI — no token in code) and exits 0 ONLY
   when `typecheck`, `tests` and every other check main requires finished green. Otherwise it says plainly which
   check is red / still running / missing, and exits 1. An admin merge never excuses a red check. */
import { execFileSync } from 'node:child_process';

const REPO = 'StoryTownUS/story-town';
const ALWAYS = ['typecheck', 'tests'];
const sha = process.argv[2];
if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha)) {
    console.error('usage: npm run deploy:gate -- <commit sha>   (e.g. $(git rev-parse origin/main))');
    process.exit(2);
}

const gh = (path, { optional = false } = {}) => {
    try {
        return JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (e) {
        if (optional) return null;
        console.error(`deploy-gate: could not read ${path} from GitHub — ${String(e.stderr || e.message).trim()}`);
        process.exit(1);
    }
};

// Every check main requires: the repo rulesets + classic branch protection (that one needs admin; skip if unreadable).
const required = new Set(ALWAYS);
for (const page of gh(`repos/${REPO}/rules/branches/main`)) {
    for (const r of page) if (r.type === 'required_status_checks') for (const c of r.parameters.required_status_checks) required.add(c.context);
}
const classic = gh(`repos/${REPO}/branches/main/protection/required_status_checks`, { optional: true });
for (const page of classic ?? []) for (const c of page.contexts ?? []) required.add(c);

// What GitHub says about this commit: check runs (Actions) + old-style commit statuses. Latest run per name wins (re-runs).
const seen = new Map();
for (const page of gh(`repos/${REPO}/commits/${sha}/check-runs?per_page=100`)) {
    for (const r of page.check_runs) {
        const prev = seen.get(r.name);
        if (!prev || r.id > prev.id) seen.set(r.name, { id: r.id, state: r.status === 'completed' ? r.conclusion : r.status, url: r.html_url });
    }
}
for (const page of gh(`repos/${REPO}/commits/${sha}/statuses?per_page=100`)) {
    for (const s of page) if (!seen.has(s.context)) seen.set(s.context, { id: s.id, state: s.state, url: s.target_url }); // newest first
}

let ok = true;
console.log(`deploy-gate: ${REPO} @ ${sha}`);
for (const name of [...required].sort()) {
    const c = seen.get(name);
    const state = c?.state ?? 'missing (never ran on this commit)';
    const green = state === 'success';
    if (!green) ok = false;
    const word = green ? 'GREEN  ' : !c ? 'MISSING' : ['queued', 'in_progress', 'pending', 'waiting', 'requested'].includes(state) ? 'PENDING' : 'RED    ';
    console.log(`  ${word}  ${name}: ${state}${!green && c?.url ? `  ${c.url}` : ''}`);
}
console.log(ok ? 'deploy-gate: PASS — every required check is green.' : 'deploy-gate: FAIL — do NOT deploy this commit. An admin merge never excuses a red check.');
process.exit(ok ? 0 : 1);
