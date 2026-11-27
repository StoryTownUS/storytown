// @vitest-environment jsdom
/* LOCK — FIX S1 (Klotho check 14, 2026-11-18): what reaches the AD chat.
   KC14-1 a read's row is ONE plain line the app builds (ad-read-lines) — every read tool has one (walks AD_TOOLS);
          rendered with the real read text, no tool name / id / "$" / AD-only words show.
   KC14-2 no prices unless the director asked: `costAsked`; the honesty check holds the record's B7 reply.
   KC14-3 the AD's dropped `job` → `jobUsed` on the step record (startFromJobPrecheck).
   KC14-4 Escape closes the shot panel's lists (CardPicker) and gives focus back to the button. */
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { renderToStaticMarkup } from 'react-dom/server';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { READ_LINES, readStepLine } from '@/lib/assistant-director/ad-read-lines';
import { stepLine } from '@/lib/assistant-director/ad-loop';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { costAsked } from '@/lib/assistant-director/ad-job-quote';
import { checkReply, saysUnaskedPrice } from '@/lib/assistant-director/ad-honesty';
import { startFromJobPrecheck } from '@/lib/assistant-director/ad-muybridge-tools';
import { ADStepLine } from '@/components/assistant-director/ADThinking';
import { CardPicker } from '@/components/vpb/MuybridgePicker';
import { useSegments } from '@/stores/segment-store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => { root?.unmount(); }); root = null; document.body.innerHTML = ''; });
/** The row as the chat draws it (ADStepLine), as text. */
const rowText = (line: string) => { const el = document.createElement('div'); el.innerHTML = renderToStaticMarkup(<ADStepLine text={line} />); return el.textContent ?? ''; };

/* The record's REAL read texts (klotho-check-14/ad-events.json, B7 + B1). */
const B7_MESSAGE = `6 of 6 engines are ready for a Reference to Video shot (Start from Ingredients) of 5.0 s. Render box: NOT reachable right now (off or not connected). Clip tools on your GPU (runGpuTool, a new take): ready — 4K / 8K, Upscale 2x, Alpha Matte (listGpuTools: why, and the size each makes).
Ready (name — id; jobs; where; this job's price):
- MiniMax H3 Max — fal-minimax-h3-max|minimax-h3-max (t2v, i2v, first+last frame; your key, $0.80 for 5 s at 1080p at 21:9 · exact size shown after the first take, not proven yet; wait: no past runs — usually a few minutes; starts from: First frame, Ingredients)
- Kling 4.0 Flash — fal-kling-v4-flash|kling-v4-flash (t2v, i2v; your key, $0.47 for 5 s at 1464×628, proven; starts from: First frame, Ingredients)
Also on your GPU, for other jobs (pass job to list them): LTX 2.5 Draft · your GPU — comfyui|ltx-2.5-text-image-to-video-v2-draft (t2v, i2v); Seedance — fal-seedance-2.5|seedance-2.5.
This shot uses Kling 4.0 Flash. Each price is THIS job at the size and length it will really be sent — the same function Usage logs the run with. Say a price exactly as written, never multiply a rate yourself, never call it an estimate.`;
const B7_DATA = {
    job: 'image-to-video', current: 'fal-kling-v4-flash|kling-v4-flash', seconds: 5,
    engines: ['fal-minimax-h3-max|minimax-h3-max', 'fal-kling-v4-flash|kling-v4-flash', 'fal-minimax-h3|minimax-h3', 'fal-kling-v4|kling-v4',
        'fal-minimax-h3-max-ref|minimax-h3-max', 'higgsfield|higgsfield/cinema-studio/4.0'].map((id) => ({ id, ready: true, usd: 0.8, pricePerSec: 0.08 })),
};
const B1_MESSAGE = '2 of 6 cards still need a picture: CONDUCTOR\'S WAND (shown), CONDUCTOR\'S PODIUM (shown). Each shot\'s picture is built from these. Ask the director which to make — a picture is made only when they ask for it. End your reply with: "Which should I make — CONDUCTOR\'S WAND, CONDUCTOR\'S PODIUM, or none?"';
const B7_REPLY = "Engines ready for Shot 1A's Reference to Video (Start from Ingredients):\n\n- **MiniMax H3 Max · fal.ai** — $0.80\n- **Kling 4.0 Flash · fal.ai** — $0.47 (current)\n- **MiniMax H3 · fal.ai** — $0.30\n- **Kling 4.0 · fal.ai** — $1.18\n- **MiniMax H3 Max Reference · fal.ai** — $0.80\n- **Higgsfield Cinema Studio 4.0** — $2.31";

const READS = AD_TOOLS.filter((t) => t.reads === true);
const TOOL_KEYS = AD_TOOLS.map((t) => t.key).filter((k) => k.length > 4);
const RAW = /\$\d|\|[a-z]|name — id|pass job|Say a price|never multiply|End your reply|Ask the director|\bseg-[a-z0-9]/i;

describe('KC14-1: every read has its ONE plain line', () => {
    it('walks the AD tool list: each read tool has a line, and the table names only read tools', () => {
        expect(READS.length).toBeGreaterThan(30);
        expect(READS.filter((t) => !READ_LINES[t.key]).map((t) => t.key), 'read tools with no plain line').toEqual([]);
        const readKeys = new Set(READS.map((t) => t.key));
        expect(Object.keys(READ_LINES).filter((k) => !readKeys.has(k)), 'lines for tools that are not reads').toEqual([]);
    });

    it('rendered with the real read text, no row shows a tool name, an id, a price or AD-only words', () => {
        for (const t of READS) {
            const res = { ok: true, message: B7_MESSAGE, data: t.key === 'listVideoEngines' ? B7_DATA : { anything: 'fal-x|y' } };
            const shown = stepLine(t.key, { ...res, say: readStepLine(t.key, { forShot: '1A', segmentId: 'seg-mwlb8yfp-befqjw', scene: 2 }, res)! });
            const text = rowText(shown);
            expect(text, t.key).not.toMatch(RAW);
            expect(TOOL_KEYS.filter((k) => new RegExp(`\\b${k}\\b`).test(text)), `${t.key}: ${text}`).toEqual([]);
            expect(text.split('\n'), t.key).toHaveLength(1);
        }
    });

    it('the record\'s two reads say what the app found', () => {
        expect(readStepLine('listVideoEngines', { forShot: '1A' }, { ok: true, message: B7_MESSAGE, data: B7_DATA })).toBe('Looked at which engines can make Shot 1A — 6 can');
        expect(readStepLine('listVideoEngines', {}, { ok: true, message: B7_MESSAGE, data: { ...B7_DATA, job: 'text-to-video' } })).toBe('Looked at which engines can make a text to video shot — 6 can');
        expect(readStepLine('bibleStatus', {}, { ok: true, message: B1_MESSAGE })).toBe('Looked at the Story Bible — 2 of 6 cards still need a picture');
    });

    it('the executor puts the line in `say` for a read; the brain\'s `message` is untouched', async () => {
        const out = await executeADTool({ tool: 'readActionLog', args: {} });
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        expect(out.result.say).toBe('Read my action record');
        expect(out.result.message).not.toBe(out.result.say);
        expect(stepLine('readActionLog', out.result)).toBe('Read my action record');
    });
});

describe('KC14-2: no prices unless the director asked', () => {
    it('cost words', () => {
        for (const w of ['How much is Kling 4.0 for 1A?', 'what is the price', 'what does it cost', 'which is cheapest', 'is there a cheaper one', 'my budget', 'under $1?'])
            expect(costAsked(w), w).toBe(true);
        for (const w of ['Which engines can make shot 1A?', 'Please check the app now: which engines can make shot 1A?', 'How long does a MiniMax H3 video usually take?', ''])
            expect(costAsked(w), w).toBe(false);
    });

    const facts = (director: string) => ({ gpuRented: false, unreadReds: [], jobs: [], app: { director, tools: '' } as never });
    const read = [{ tool: 'listVideoEngines', ok: true, message: B7_MESSAGE }];

    it('the record\'s B7 reply (prices on every line, none asked) is held', () => {
        const v = checkReply(B7_REPLY, read, undefined, facts('Which engines can make shot 1A?'));
        expect(v.ok).toBe(false);
        expect(!v.ok && v.kind).toBe('unasked-price');
    });

    it('a "how much" turn keeps its price; Settings → Usage words are fine', () => {
        const v = checkReply('Kling 4.0 for Shot 1A: $1.18 for 5 s.', read, undefined, facts('How much is Kling 4.0 for 1A?'));
        expect(!v.ok && v.kind).not.toBe('unasked-price');
        expect(saysUnaskedPrice('Settings → Usage shows $0.47 for that run.')).toBe(false);
        expect(saysUnaskedPrice('Kling 4.0 Flash — $0.47')).toBe(true);
    });
});

describe('KC14-3: the job the app used is on the step record', () => {
    it('the AD\'s job is dropped for a Start from shot and jobUsed says the real one (also when the AD sent none)', () => {
        useSegments.setState({ segments: [{ id: 'seg-c', job: 'text-to-video', startFrom: 'first-frame', start: 0, duration: 5, prompt: '' } as never] });
        const sent: Record<string, unknown> = { segmentId: 'seg-c', job: 'image-to-video' };
        startFromJobPrecheck(sent);
        expect(sent.job).toBeUndefined();
        expect(sent.jobUsed).toBe('image-to-video');
        const none: Record<string, unknown> = { segmentId: 'seg-c' };
        startFromJobPrecheck(none);
        expect(none.jobUsed).toBe('image-to-video');
        useSegments.setState({ segments: [{ id: 'seg-d', job: 'text-to-video', start: 0, duration: 5, prompt: '' } as never] });
        const plain: Record<string, unknown> = { segmentId: 'seg-d', job: 'text-to-video' };
        startFromJobPrecheck(plain);
        expect(plain).toEqual({ segmentId: 'seg-d', job: 'text-to-video' }); // no Start from → nothing derived
    });
});

describe('KC14-4: Escape closes the shot panel\'s lists', () => {
    for (const which of ['Model', 'Resolution']) {
        it(`${which} list: Escape closes it (even inside a panel that stops keys) and focus goes back to its button`, () => {
            root = createRoot(document.body);
            act(() => {
                root!.render(
                    <div className="seg-settings" onKeyDown={(e) => e.stopPropagation()}>
                        <CardPicker value="a" rows={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] as never} label={which} onPick={() => {}} />
                    </div>);
            });
            const btn = document.querySelector('.seg-settings button') as HTMLButtonElement;
            act(() => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
            expect(document.querySelector('[role="listbox"]')).not.toBeNull();
            const row = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'B') as HTMLElement;
            row.focus();
            act(() => { row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
            expect(document.querySelector('[role="listbox"]')).toBeNull();
            expect(document.activeElement).toBe(btn);
        });
    }
});
