/* NO-PRICES lock (owner 2026-11-11): "No prices in the app except Settings → Usage — otherwise the whole application
   looks like a store." Allowed: Settings → Usage, the Plan/billing tab, the AD's answer when the director asks
   "how much?" (lookUpPrice → pricedQuoteLine), the AD brain daily-alarm banner. Prices are still computed exactly by
   the deciders (Usage records the truth) — they are just not SHOWN.
   Two halves: (1) the AD card builders, run with real numbers, never print a currency; (2) a scan of every UI file
   for currency patterns ("$" + digit, "$${…}", ">${…}", "/s" rates, the price formatters) outside the allow-list. */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { payCardLine, pricedCardLine } from '@/lib/studio-bridge/pay-card-line';
import { quoteLine, pricedQuoteLine, bigJobAsk, bigPriceAsk, type JobQuote } from '@/lib/assistant-director/ad-job-quote';
import { budgetVerdict } from '@/lib/assistant-director/ad-budget';
import { costlyGate } from '@/lib/assistant-director/ad-executor';
import { askLeadIn } from '@/lib/assistant-director/ad-honesty';
import { videoCellLine, type VideoCell } from '@/components/vpb/ltx/video-cell';
import type { ADTool } from '@/lib/assistant-director/ad-tools';

const MONEY = /\$\s?\d|\d\s?USD\b|\bper second\b|\/s\b/;

describe('NO-PRICES: the AD card builders never print a price', () => {
    const q: JobQuote = { usd: 4.2, sizeText: '1280×720', seconds: 6, engine: 'LTX 2.5 Fast · fal.ai', cheaper: { sizeText: '854×480', usd: 1.1, setting: '480p' } };

    it('the pay card line is "Engine · Provider · length · W×H"', () => {
        expect(payCardLine({ engine: 'LTX 2.5 Fast · fal.ai', seconds: 6, sizeText: '1280×720', usd: 0.54 })).toBe('LTX 2.5 Fast · fal.ai · 6 s · 1280×720');
        expect(quoteLine(q)).toBe('LTX 2.5 Fast · fal.ai · 6 s · 1280×720');
        for (const s of [bigJobAsk(q), bigPriceAsk(9), payCardLine({ engine: 'X · fal', amount: '34 characters', usd: 0.0034 })]) expect(s).not.toMatch(MONEY);
    });

    it('the decider still prices it exactly — only the AD\'s "how much?" answer says it', () => {
        expect(pricedQuoteLine(q)).toBe('LTX 2.5 Fast · fal.ai · 6 s · 1280×720 · $4.20');
        expect(pricedCardLine({ engine: 'E', usd: 0.0034 })).toBe('E · $0.0034');
    });

    it('the over-cap card says "This would pass your project spending limit" with no amounts', () => {
        const tool = { key: 'generateVideo', label: 'Make a video' } as ADTool;
        const entry = { capUsd: 5 } as never;
        const over = budgetVerdict(tool, {}, entry, 4.2, 3, q);
        expect(over.kind).toBe('over');
        expect(over.overPrompt).toMatch(/^This would pass your project spending limit — go ahead anyway\?/);
        const unknown = budgetVerdict(tool, {}, entry, null, 3, null);
        const fits = budgetVerdict(tool, {}, entry, 0.5, 1, q);
        for (const v of [over, unknown, fits]) {
            expect(v.overPrompt).not.toMatch(MONEY);
            expect(v.withinLine).not.toMatch(MONEY);
            expect(v.bigPrompt).not.toMatch(MONEY);
            for (const mode of ['manual', 'smart', 'off'] as const) {
                const g = costlyGate(v, mode, false, () => 'Make shot 1?');
                expect(JSON.stringify(g)).not.toMatch(MONEY);
            }
        }
    });

    it('the shot card / tool card video line has no price', () => {
        const cell = { words: 'Kling 4.0 Flash · fal.ai', send: { seconds: 5, resolution: '720p' }, sizeText: '1280×720', usd: 0.42, local: false, notes: [] } as unknown as VideoCell;
        expect(videoCellLine(cell)).toBe('Kling 4.0 Flash · fal.ai · 5 s · 1280×720');
    });

    it('a dollar amount the AD puts beside the card is held back (it does not volunteer prices)', () => {
        const r = askLeadIn('Shot 1 is ready to make. It costs $0.54 on fal.', 'Make shot 1? LTX 2.5 Fast · fal.ai · 6 s · 1280×720.');
        expect(r.kept).toBe('Shot 1 is ready to make.');
        expect(r.heldBack.join(' ')).toMatch(/\$0\.54/);
    });
});

/* ─── (1b) the ONE pinned ask-card exception (owner 2026-11-14): the cloud GPU rent card carries RunPod's live rate —
   the same exception as the Settings rent picker (RentGpuPanel below). Built ONLY by cloud-gpu `rentPriceCard`, called
   ONLY from the AD's gpu estimate. Another caller = an owner decision (add it here with the reason). ─── */
const ASK_CARD_PRICE_EXCEPTIONS: Record<string, string> = {
    'lib/assistant-director/ad-cloud-gpu-tools.ts': 'GPU rent / extend ask card: rate × hours from RunPod\'s live market (owner live test 2026-11-14)',
};
describe('NO-PRICES: the one pinned ask-card exception — the GPU rent card', () => {
    it('rentPriceCard says the rate and the most it can cost; no other file builds it', async () => {
        const { rentPriceCard } = await import('@/lib/cloud-gpu/cloud-gpu');
        expect(rentPriceCard({ name: 'A100 SXM', memoryGb: 80, pricePerHour: 2.19 }, 5)).toMatch(/\$2\.19\/h · up to 5 h \(at most \$10\.95\) · setup about 16 min \(≈ \$0\.58 of it\)/);
        const callers: string[] = [];
        const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== '__tests__') walk(p); } else if (/\.tsx?$/.test(n) && /\brentPriceCard\(/.test(readFileSync(p, 'utf8'))) callers.push(relative(ROOT, p).replace(/\\/g, '/')); } };
        walk(ROOT);
        expect(callers.filter((f) => f !== 'lib/cloud-gpu/cloud-gpu.ts').sort()).toEqual(Object.keys(ASK_CARD_PRICE_EXCEPTIONS));
    });
});

/* ─── (2) the UI scan ─── */
const ROOT = join(__dirname, '..');
const SCAN_DIRS = ['components', 'hooks', 'app', 'stores'];
/** Not the app the director works in (owner dashboards, marketing pages, server routes, dev pages). The Academy
 *  (src/academy) is not scanned: its lessons use made-up costs as teaching examples, not app prices. */
const SKIP_DIRS = ['app/api', 'app/observability', 'app/landing', 'app/dev', 'vendor'];
/** The allowed places — each with why. Adding a file here is an owner decision. */
const ALLOW: Record<string, string> = {
    'components/SettingsPanel.tsx': 'Settings → Usage tab (renderCost)',
    'components/settings/ProjectBudgetSection.tsx': 'Settings → Usage: the project spending limit',
    'components/settings/PlanTab.tsx': 'Plan / billing tab',
    'hooks/usage-events.ts': 'the AD brain daily-alarm banner',
    'stores/ad-budget-store.ts': 'formatUsd — used by Usage and the AD\'s answer about the budget',
    'components/lab/LabCanvas.tsx': '"$node.handle" references, not money',
    'components/vpb/tool-output.ts': 'defines priceWords (kept for its tests); any UI caller is caught by the formatter pattern',
    'components/vpb/ltx/FinishFilmPanel.tsx': 'Finish the film: ONE total for the whole batch + its one OK (owner GO 2026-11-23: "ONE total price … one OK for the whole batch")',
    'components/settings/RentGpuPanel.tsx': 'Settings → Cloud GPU picker: RunPod\'s live rate per GPU (owner 2026-11-13: "offer current market rates, not only the A100")',
};
const PATTERNS: Array<[string, RegExp]> = [
    ['"$" + digit', /\$\d/],
    ['"$${…}" price template', /\$\$\{/],
    ['">${price}" in JSX', />\$\{[^}]*(?:price|cost|usd)/i],
    ['a "/s" rate', /(?:\}|\d)\/s(?:ec)?\b/],
    ['a price formatter', /\b(?:priceWords|cardUsd|sayUsd|formatUsd|pictureUsd|sheetUsd|formatCost|formatCostDisplay|formatAudioCostDisplay|formatCostEstimate|priceLabelOf|pricedQuoteLine|pricedCardLine)\s*\(|\.priceLabel\b/],
];

function files(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        const rel = relative(ROOT, p).replace(/\\/g, '/');
        if (SKIP_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`)) || name === '__tests__') continue;
        if (statSync(p).isDirectory()) out.push(...files(p));
        else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) out.push(p);
    }
    return out;
}
/** Comments out; regex replacement strings ('$1') out. */
function code(src: string): string[] {
    return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .split('\n').map((l) => l.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'))
        .map((l) => (/\.replace\(/.test(l) ? l.replace(/\$\d/g, '') : l));
}

describe('NO-PRICES: no UI file shows a price outside the allow-list', () => {
    it('scans every app UI file', () => {
        const hits: string[] = [];
        for (const dir of SCAN_DIRS) {
            for (const f of files(join(ROOT, dir))) {
                const rel = relative(ROOT, f).replace(/\\/g, '/');
                if (ALLOW[rel]) continue;
                code(readFileSync(f, 'utf8')).forEach((line, i) => {
                    for (const [what, re] of PATTERNS) if (re.test(line)) hits.push(`src/${rel}:${i + 1} — ${what}: ${line.trim().slice(0, 140)}`);
                });
            }
        }
        expect(hits, `Prices shown outside Settings → Usage (owner NO-PRICES lock):\n${hits.join('\n')}`).toEqual([]);
    });
});
