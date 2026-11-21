#!/usr/bin/env node
/**
 * Studio Bridge one-door lock (owner rule 2026-11-05; hardened 2026-11-06, BRIDGE-L1).
 *
 * Every AI job goes through the Studio Bridge with the user's WHOLE key bag. This check fails when a
 * file outside the Bridge's manifests:
 *   • calls an AI maker's web address directly            (rule "maker-call")
 *   • hand-picks key fields into a request body           (rule "hand-keys")
 *   • reads a provider key from the server environment    (rule "env-key")
 *   • puts a Google key in a web address (?key=)          (rule "key-in-url", security)
 *
 * Maker hosts live in scripts/bridge-door-hosts.json (plain domain/path-prefix strings — dots are
 * escaped here, not in the JSON). src/__tests__/bridge-door-hosts.test.ts asserts every real provider
 * endpoint under src/lib/studio-bridge/manifests/** matches one of these patterns, so a new manifest
 * that calls an unlisted host fails CI even though manifests/ is itself exempt from the scan below.
 *
 * Today's tangle is frozen in scripts/bridge-door-baseline.json. A file may only go DOWN.
 * A new file, or a file that gains hits, fails. After cleaning a file:  node scripts/check-bridge-door.mjs --update
 * (--update only ever lowers counts; it refuses to raise one.)
 *
 * The baseline file itself can't be hand-edited to raise a count and slip past review: run with
 * `--against <git-ref>` (e.g. `--against origin/main` or `--against HEAD`) to fail loudly if the
 * *working* baseline has a new file, or a higher count for any existing file, vs. the baseline committed
 * at that ref. CI runs this against the PR base; the pre-commit path (manual today — no husky in this
 * repo yet) should run `node scripts/check-bridge-door.mjs --against HEAD` before every commit.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'src');
const BASELINE = path.join(ROOT, 'scripts', 'bridge-door-baseline.json');
const HOSTS_FILE = path.join(ROOT, 'scripts', 'bridge-door-hosts.json');

// Files that ARE the door, or define keys, or are dead code — never counted.
const SKIP = [
    /^src\/lib\/studio-bridge\/manifests\//,
    /^src\/lib\/studio-bridge\/senders\//,          // Bridge-internal sender lane (ai7+@ai-sdk/fal override) — part of the door, not a bypass
    /^src\/lib\/studio-bridge\/(key-access|local-tools)\.ts$/,
    /^src\/lib\/ai\/key-bag\.ts$/,
    /^src\/lib\/providerStore\.ts$/,
    /^src\/lib\/openrouter-connect\.ts$/,          // OAuth key exchange, not an AI call
    /^src\/app\/connect\//,
    /^src\/__tests__\//, /\.test\.tsx?$/,
    /^src\/app\/\(studio\)\//, /^src\/components\/studio\//,   // Studio = deprecated dead code
    /^src\/vendor\//,
    /\/_legacy\//,
];

// Plain host/path-prefix strings, shared with src/__tests__/bridge-door-hosts.test.ts — see
// scripts/bridge-door-hosts.json. Escape the dots here so both readers use the same list unescaped.
export const HOSTS = JSON.parse(readFileSync(HOSTS_FILE, 'utf8'));
const HOST_PATTERNS = HOSTS.map(h => h.replace(/\./g, '\\.'));
const KEY_FIELDS = '(openai|google|anthropic|openrouter|fal|elevenlabs|minimax|stability|luma|runway|kling|ltxDirect|ltxApi|worldlabs|bfl|replicate|hedra|syncLabs|akool|suno|siliconflow|higgsfield)Key';
const RULES = {
    'maker-call': new RegExp(`(${HOST_PATTERNS.join('|')})`, 'g'),
    // `falKey: x` / `falKey,` inside an object literal = a hand-picked key list
    'hand-keys': new RegExp(`\\b${KEY_FIELDS}\\s*[:,}]`, 'g'),
    'env-key': /process\.env\.(?!NEXT_PUBLIC_SUPABASE|SUPABASE|NODE_ENV|VERCEL|POSTHOG|NEXT_PUBLIC_POSTHOG|STRIPE|KV_|STORYEMB|NEXT_PUBLIC_SITE|NEXT_PUBLIC_APP)[A-Z_]*(API_KEY|_KEY|_TOKEN|COMFYUI_URL)\b/g,
    'key-in-url': /[?&]key=\$\{/g,
};

function walk(dir, acc = []) {
    for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        const s = statSync(p);
        if (s.isDirectory()) walk(p, acc);
        else if (/\.(ts|tsx|mjs|js)$/.test(name)) acc.push(p);
    }
    return acc;
}

function scan() {
    const hits = {};
    for (const abs of walk(SRC)) {
        const rel = path.relative(ROOT, abs).split(path.sep).join('/');
        if (SKIP.some(r => r.test(rel))) continue;
        const text = readFileSync(abs, 'utf8')
            // ignore comments so docs that *mention* a host don't count
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/(^|[^:])\/\/.*$/gm, '$1');
        for (const [rule, re] of Object.entries(RULES)) {
            const n = (text.match(re) || []).length;
            if (n > 0) (hits[rel] ??= {})[rule] = n;
        }
    }
    return hits;
}

// Step 4 (owner 2026-11-16, Silvana S2/S21): these writing doors go THROUGH route() — never generateText /
// executeManifest (the Bridge's executor without route(): no guest-key routing, no Usage row), never a direct fetch.
// A file may join this list; it never leaves it without the owner.
const ROUTE_ONLY = [
    'src/app/api/enhance-shot-prompt/route.ts',
    'src/app/api/film-spell-check/route.ts',
    'src/app/api/technical-script/route.ts',
    'src/app/api/ad-chat-summary/route.ts',
    'src/lib/llm/bridge-text.ts',
];
const offRoute = [];
for (const rel of ROUTE_ONLY) {
    const abs = path.join(ROOT, rel);
    if (!existsSync(abs)) { offRoute.push(`${rel}  (missing — a route-only door may not vanish)`); continue; }
    const code = readFileSync(abs, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    if (/\b(generateText|executeManifest)\s*\(|\bfetch\s*\(/.test(code)) offRoute.push(`${rel}  calls generateText / executeManifest / fetch — use route() (lib/llm/bridge-text.ts)`);
    if (!/\b(route|bridgeText)\s*\(/.test(code)) offRoute.push(`${rel}  never calls route() / bridgeText()`);
}
if (offRoute.length) {
    console.error('✗ Studio Bridge one-door lock: a route-only writing door left route().');
    for (const o of offRoute) console.error('  ' + o);
    process.exit(1);
}

const now = scan();
const update = process.argv.includes('--update');
const init = process.argv.includes('--init');
const againstIdx = process.argv.indexOf('--against');
const against = againstIdx !== -1 ? process.argv[againstIdx + 1] : null;
const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};

function total(o) { return Object.values(o).reduce((s, r) => s + Object.values(r).reduce((a, b) => a + b, 0), 0); }

if (against) {
    if (!against) throw new Error('bridge-door: --against needs a git ref, e.g. --against origin/main');
    let refBaselineRaw;
    try {
        refBaselineRaw = execFileSync('git', ['show', `${against}:scripts/bridge-door-baseline.json`], { cwd: ROOT, encoding: 'utf8' });
    } catch (err) {
        throw new Error(`bridge-door: couldn't read scripts/bridge-door-baseline.json at ref "${against}" (${err.message}). Is the ref fetched (fetch-depth) and does the file exist there?`);
    }
    const refBase = JSON.parse(refBaselineRaw);
    const grown = [];
    for (const [file, rules] of Object.entries(base)) {
        const wasAtRef = refBase[file];
        if (!wasAtRef) { grown.push(`${file}  (new file in baseline, not in ${against}) — any count → added`); continue; }
        for (const [rule, n] of Object.entries(rules)) {
            const refN = wasAtRef[rule] ?? 0;
            if (n > refN) grown.push(`${file}  ${rule}: ${refN} (at ${against}) → ${n} (working)`);
        }
    }
    if (grown.length) {
        console.error(`✗ Studio Bridge one-door lock: scripts/bridge-door-baseline.json grew vs ${against}.`);
        console.error('  The baseline may only shrink. Clean the file(s) below instead of raising their count,');
        console.error('  or if BRIDGE-L1\'s one-time pre-approved raise applies, say so explicitly in the PR.\n');
        for (const g of grown) console.error('  ' + g);
        process.exit(1);
    }
    console.log(`✓ bridge-door --against ${against}: baseline did not grow (${total(base)} hits vs ${total(refBase)} at ${against}).`);
    process.exit(0);
}

if (init) {
    writeFileSync(BASELINE, JSON.stringify(sortObj(now), null, 1) + '\n');
    console.log(`bridge-door: baseline written (${Object.keys(now).length} files).`);
    process.exit(0);
}

const worse = [];
const better = [];
for (const [file, rules] of Object.entries(now)) {
    for (const [rule, n] of Object.entries(rules)) {
        const was = base[file]?.[rule] ?? 0;
        if (n > was) worse.push(`${file}  ${rule}: ${was} → ${n}`);
        if (n < was) better.push(`${file}  ${rule}: ${was} → ${n}`);
    }
}
for (const [file, rules] of Object.entries(base)) {
    for (const [rule, was] of Object.entries(rules)) {
        if (!(now[file]?.[rule])) better.push(`${file}  ${rule}: ${was} → 0`);
    }
}


if (worse.length) {
    console.error('✗ Studio Bridge one-door lock: new AI calls or key lists outside the Bridge.');
    console.error('  Route the job through the Studio Bridge (route() / /api/studio-bridge) with the WHOLE key bag');
    console.error('  (client: providerKeys: getProviderConfig(); server: keyBagFromRequest(body)). Ask "what can my keys');
    console.error('  run?" via src/lib/studio-bridge/key-access.ts — never a hand list.\n');
    for (const w of worse) console.error('  ' + w);
    process.exit(1);
}
if (update) {
    // lower-only: keep the smaller of base/now per rule
    const next = {};
    for (const [file, rules] of Object.entries(now)) next[file] = { ...rules };
    writeFileSync(BASELINE, JSON.stringify(sortObj(next), null, 1) + '\n');
    console.log(`bridge-door: baseline lowered (${total(base)} → ${total(next)} hits, ${Object.keys(next).length} files).`);
    process.exit(0);
}
if (better.length) {
    console.log(`✓ bridge-door: ${better.length} spot(s) cleaned — run \`node scripts/check-bridge-door.mjs --update\` to lock the gain:`);
    for (const b of better) console.log('  ' + b);
} else {
    console.log(`✓ bridge-door: no new bypasses (${total(now)} known hits in ${Object.keys(now).length} files, may only shrink).`);
}

function sortObj(o) { return Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])); }
