#!/usr/bin/env node
/**
 * GUARD Q2 — ONE TRUTH (owner OK 2026-11-18). Klotho checks 10–12 found the same fact computed twice, differently
 * (the wait words, the shot's job word, the engines a shot can use, the made size). Each fact now has ONE function;
 * this check fails when code OUTSIDE its owner file re-implements it:
 *
 *   job word     lib/shot-video-plan  shotJobLabel / startFromJob   (never `startFromJob(…)?.label ?? …`, never TOOL_NAME[seg.job])
 *   engines      lib/shot-video-plan  shotEngines(…, shape) / splitByShape / shotShapeWhy  (never START_MODES walked by hand)
 *   wait words   lib/job-status       waitRuns → ad-background-job waitWords / pastRunsWait (never "usually about …" built elsewhere)
 *   made size    vpb/ltx/video-cell   takeMadeSize                (never a take record's `.Resolution` read elsewhere)
 *   price        studio-bridge        videoCostUsd (the Usage price) via the Bridge price door (ad-job-quote, cell-price)
 *   make started ad-honesty           presentsMakeUnderway (FIX R1, KC13-1) — the ONE broad "under way" test; never a
 *                                     narrow phrase check (claimsRunning) called on its own outside the honesty files
 *   can't reason vpb/ltx/video-cell   doorWhy (FIX R1, KC13-6) — plain words, never "door … endpoint wired"
 *
 * Patterns are precise on purpose (a false alarm teaches people to ignore the check). Allow-list = the owner files +
 * files that WRITE the fact (the runner writes a take's Resolution) or only QUOTE it to the brain.
 * Run: npm run check:one-truth (part of npm run check:bridge, which GitHub runs).  Test: src/__tests__/one-truth-lock.test.ts
 * `--root <dir>` scans <dir>/src instead (the test's fake offending file).
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';

const here = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const at = process.argv.indexOf('--root');
const root = at > 0 ? path.resolve(process.argv[at + 1]) : here;

export const RULES = [
    { fact: 'job word', re: /startFromJob\([^)]*\)\?\.label\s*\?\?/, why: 'builds the shot\'s job word by hand — call shotJobLabel(seg)',
        allow: ['src/lib/shot-video-plan.ts'] },
    { fact: 'job word', re: /TOOL_NAME\[\s*(?:seg|s|shot|segment|updated|full|saved)\??\.job\b/, why: 'a SHOT\'s job word from its card kind (a Start from shot is Image/Reference to Video) — call shotJobLabel(seg)',
        allow: ['src/lib/shot-video-plan.ts'] },
    { fact: 'engines', re: /\bSTART_MODES\s*\[|Object\.(?:entries|keys|values)\(\s*START_MODES\s*\)/, why: 'walks START_MODES by hand — the engines a shot can use = shotEngines(…, shape)',
        allow: ['src/lib/studio-bridge/reference-images.ts', 'src/lib/shot-video-plan.ts',
            // endpoint → its engine's NAME (a plan row's words), not a list of engines a shot can use
            'src/components/vpb/ltx/shot-video-plan-now.ts'] },
    { fact: 'engines', re: /\bshapes?\.some\(\s*\(?\s*a\s*\)?\s*=>\s*Math\.abs\(Math\.log\(/, why: 'a private shape check — shotShapeWhy / splitByShape (lib/shot-video-plan)',
        allow: ['src/lib/shot-video-plan.ts'] },
    { fact: 'wait words', re: /(['"`])[^'"`\n]*\b(?:usually about|the wait is usually|usually under a minute)\b/, why: 'builds wait words by hand — waitWords / pastRunsWait over waitRuns',
        allow: ['src/lib/assistant-director/ad-background-job.ts', 'src/lib/job-status/job-status.ts',
            'src/lib/assistant-director/ad-honesty-grounded.ts', // reads the step's own wait words to check the AD
            'src/lib/assistant-director/ad-skills.ts'] },        // the brain's instructions quote the job list's words
    { fact: 'wait words', re: /\bwaitKind\s*===/, why: 'picks the runs a wait is read from by hand — waitRuns (lib/job-status)',
        allow: ['src/lib/job-status/job-status.ts'] },
    { fact: 'made size', re: /\.Resolution\b/, why: 'reads a take record\'s size by hand — takeMadeSize (video-cell)',
        allow: ['src/components/vpb/ltx/video-cell.ts',
            'src/components/vpb/ltx/use-segment-runner.ts', // WRITES the take record's Resolution
            'src/lib/draft-finish.ts'] },                    // the take's own pixels for the finishing tools (no engine claim)
    { fact: 'price', re: /\bvideoCostUsd\(/, why: 'prices a video outside the Bridge price door — quoteVideoJob (ad-job-quote) / cell-price',
        allow: ['src/lib/studio-bridge/', 'src/lib/assistant-director/ad-job-quote.ts', 'src/lib/ai/post-processing-router.ts'] },
    // FIX R1 (owner 2026-11-18): the AD's words are checked against the app's STATE by the ONE broad test
    { fact: 'make started', re: /\bclaimsRunning\(/, why: 'a narrow "is making" phrase check — the make-under-way test is presentsMakeUnderway (ad-honesty)',
        allow: ['src/lib/assistant-director/ad-honesty.ts', 'src/lib/assistant-director/ad-loop.ts'] },
    { fact: "can't reason", re: /(['"`])[^'"`\n]*\b(?:endpoint wired|door for it has)\b/, why: 'builder talk in a reason the director reads — doorWhy (video-cell) says it plainly',
        allow: [] },
];

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (name === 'node_modules' || name === '__tests__' || name.startsWith('.')) continue;
        const st = statSync(p);
        if (st.isDirectory()) walk(p, out);
        else if (/\.(ts|tsx|mjs|js)$/.test(name) && !/\.test\.|\.spec\./.test(name)) out.push(p);
    }
    return out;
}

const isComment = (l) => /^\s*(\/\/|\*|\/\*)/.test(l);
const problems = [];
for (const file of walk(path.join(root, 'src'))) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    // block comments → blank (line numbers kept): a comment that QUOTES a fact is no re-implementation
    const lines = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).split('\n');
    for (const r of RULES) {
        if (r.allow.some((a) => (a.endsWith('/') ? rel.startsWith(a) : rel === a))) continue;
        lines.forEach((l, i) => {
            const code = l.replace(/\/\/.*$/, (m) => (/['"`]/.test(m) ? m : '')); // drop a trailing line comment (not inside a string)
            if (!isComment(l) && r.re.test(code)) problems.push(`${rel}:${i + 1} [${r.fact}] ${r.why}\n      ${l.trim().slice(0, 160)}`);
        });
    }
}
if (problems.length) {
    console.error(`✗ one-truth: ${problems.length} place(s) re-implement a fact that has ONE function:`);
    for (const p of problems) console.error('  ' + p);
    console.error('  Route it through the owner function (scripts/check-one-truth.mjs header). A file that only WRITES or QUOTES the fact goes on the rule\'s allow list, with the reason.');
    process.exit(1);
}
console.log(`✓ one-truth: job word, engines, wait words, made size, price, make-started and can't-reason words each come from their one function (${RULES.length} rules).`);
