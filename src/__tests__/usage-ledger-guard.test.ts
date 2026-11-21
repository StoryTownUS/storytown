/* USAGE-BRAIN guard (owner 2026-11-11): OpenAI billed ~$57 of AD brain turns that Settings → Usage never showed.
   Rule: every API route that makes a PAID AI call (Bridge route()/executeManifest(), generateText(), a guest-metered
   direct maker fetch) also writes the Settings → Usage ledger — respondWithUsage / recordTextUsage /
   recordUsageToSupabase / recordFinishedJob, or EVERY generateText() call passes `request` (generateText writes it).
   UNRECORDED is shrink-only: an entry may leave (when fixed), never be added without the owner's OK. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const API = path.join(process.cwd(), 'src/app/api');
const PAID = /\b(route|executeManifest|generateText|meterGuestCost|meterGuestCostLater|routeVideo|routeImage|routeVoice|routeAudio|routeLipsync|routeSfx|routeMusic|routePerfTransfer)\(/;
const WRITES = /\b(respondWithUsage|recordTextUsage|recordUsageToSupabase|recordFinishedJob)\(/;

/** Paid routes that do NOT reach Usage yet — with the reason. Shrink-only. */
const UNRECORDED: Record<string, string> = {
    'bridge-test/route.ts': 'owner-only proof runs of video doors; spend goes to the dev recordAICall buffer, not Usage',
    'lab/route.ts': 'Lab: direct Google fetch, guest-metered at a flat $0.02 guess — no measured cost to record yet',
    'lab/chat/route.ts': 'Lab chat: direct Gemini fetch, guest-metered at a flat $0.01 guess — no measured cost yet',
    'lab/google/route.ts': 'Lab deep research: direct Google Interactions fetch, flat $0.10 guess — no measured cost yet',
    'bible/extract-individuals/route.ts': 'direct Gemini fetch, flat $0.02/picture guess — no measured cost yet',
    'worldlabs-generate/route.ts': '3D sets: the browser writes the row (location-set-actions) to the LOCAL ledger only — a signed-in Usage tab reads the server ledger, so it is missing there too',
};

function walk(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? walk(p) : e.name === 'route.ts' ? [p] : [];
    });
}

/** Strip comments so a comment that names route() is not a call. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** Every generateText(...) call's argument text. */
function generateTextCalls(s: string): string[] {
    const out: string[] = [];
    const re = /\bgenerateText\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
        let d = 0, i = m.index + m[0].length - 1;
        for (; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')' && --d === 0) break; }
        out.push(s.slice(m.index, i + 1));
    }
    return out;
}

describe('usage ledger guard — every paid AI route reaches Settings → Usage', () => {
    const files = walk(API);
    const rel = (f: string) => path.relative(API, f).split(path.sep).join('/');

    it('each paid route writes the ledger (or is on the shrink-only list)', () => {
        const missing: string[] = [];
        for (const f of files) {
            const s = code(fs.readFileSync(f, 'utf8'));
            if (!PAID.test(s) || UNRECORDED[rel(f)]) continue;
            const gt = generateTextCalls(s);
            const viaGenerateText = gt.length > 0 && gt.every((c) => /\brequest\b/.test(c));
            if (!WRITES.test(s) && !viaGenerateText) missing.push(rel(f));
        }
        expect(missing).toEqual([]);
    });

    it('every generateText() call in a route passes `request` (that is what writes its row)', () => {
        const bad: string[] = [];
        for (const f of files) {
            if (UNRECORDED[rel(f)]) continue;
            for (const c of generateTextCalls(code(fs.readFileSync(f, 'utf8')))) if (!/\brequest\b/.test(c)) bad.push(rel(f));
        }
        expect(bad).toEqual([]);
    });

    it('the shrink-only list names only real, still-unrecorded routes', () => {
        for (const r of Object.keys(UNRECORDED)) {
            const f = path.join(API, r);
            expect(fs.existsSync(f), `${r} is gone — remove it from UNRECORDED`).toBe(true);
            expect(WRITES.test(code(fs.readFileSync(f, 'utf8'))), `${r} records now — remove it from UNRECORDED`).toBe(false);
        }
    });

    it('the AD brain writes one row per turn, paid or failed', () => {
        const s = fs.readFileSync(path.join(API, 'chat/open-thought/route.ts'), 'utf8');
        expect(s.match(/recordTextUsage\(/g)?.length).toBe(2); // the paid answer + the failed turn
        expect(s).toMatch(/turn\.recorded = true/);
    });
});
