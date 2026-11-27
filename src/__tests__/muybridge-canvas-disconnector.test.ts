/* ═══════════════════════════════════════════════════════════════
   t_3cfafcfc — CUT A CABLE (the AD's disconnect door).

   ONE ACTION, TWO DOORS: the user cuts a cable with a PLAIN CLICK (t_942a0de1 —
   it was Shift/Alt-click before that card) → `handleEdgesChange([{type:'remove', id}])`;
   the AD has NO way to cut. This door hands the SAME removal the edge(s) between two cards.

   The body is `cutCableBetween` (components/vpb/muybridge-disconnect.ts); the canvas
   registers a thin wrapper with the real deps. These tests drive the REAL body with a
   fake canvas whose `removeEdges` mimics the shared path's rules:
     · a plain (picture) cable is removed at once;
     · a GOLD cable ASKS first and — on No — removes NOTHING (so the cable stays).
   That is the contract: ok resolves ONLY after the cable is verified gone.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
    cutCableBetween, cableMeaning, cableWord, makeWaiter, CUT_WAIT_MS,
    type CableLike, type DisconnectDeps, type RemoveAnswer,
} from '@/components/vpb/muybridge-disconnect';

const SRC = join(__dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

/** A fake canvas: an edge list + a `removeEdges` that obeys the shared path's gold rule.
 *
 *  `report` mimics the REAL canvas wrapper (`removeEdges` in MuybridgeNodeGraph): a gold cable's
 *  removal only resolves when the director answers the shared path's own box, and it RETURNS that
 *  answer ('cut' on Yes, 'refused' on a No). A plain cable removes at once and answers 'cut'. */
function fakeCanvas(initial: CableLike[], opts: { goldAnswer?: boolean; report?: boolean } = {}) {
    let edges = [...initial];
    const asked: string[] = [];
    const deps: DisconnectDeps = {
        getEdges: () => [...edges],
        removeEdges: (ids) => {
            const gone = edges.filter(e => ids.includes(e.id));
            // The shared path's GOLD branch: it asks, and only a Yes takes the shot off the
            // timeline (which is what drops the cable). A No leaves the cable exactly as it was.
            const gold = gone.filter(e => cableMeaning(e) === 'timeline');
            if (gold.length) {
                asked.push('Take shot off the timeline?');
                const apply = () => { if (opts.goldAnswer === true) edges = edges.filter(e => !ids.includes(e.id)); return (opts.goldAnswer === true ? 'cut' : 'refused') as RemoveAnswer; };
                if (opts.goldAnswer === true) edges = edges.filter(e => !ids.includes(e.id));
                if (opts.report === false) return;   // a deps that cannot report (back-compat)
                return apply();                       // the answer, reported the moment the box is answered
            }
            edges = edges.filter(e => !ids.includes(e.id));
            return opts.report === false ? undefined : 'cut';
        },
        // Real timers (1 ms) + a 40 ms budget so a "No" resolves quickly in the test (the real
        // default is 120 s, sized for a human answering the gold question).
        waitGone: (a, b) => makeWaiter(() => [...edges], () => Date.now(), (fn, ms) => { setTimeout(fn, ms); }, 1)(a, b, 40),
    };
    return { deps, asked, edges: () => edges };
}

/** A removal that stays silent until the test answers it (the AD's door while the gold box sits
 *  open) and a `waitGone` that would burn the whole 120 s budget — so a No can ONLY answer through
 *  the report. `_answer` is the director's click. */
function silentCanvas(initial: CableLike[]) {
    let edges = [...initial];
    let answer: ((a: RemoveAnswer) => void) | null = null;
    const deps: DisconnectDeps & { _answer?: (a: RemoveAnswer) => void } = {
        getEdges: () => [...edges],
        removeEdges: (ids) => new Promise<RemoveAnswer>((resolve) => {
            answer = (a) => { if (a === 'cut') edges = edges.filter(e => !ids.includes(e.id)); resolve(a); };
        }),
        waitGone: (a, b, ms = CUT_WAIT_MS) => makeWaiter(() => [...edges])(a, b, ms),
    };
    deps._answer = (a) => { const fn = answer; answer = null; fn?.(a); };
    return deps;
}

/** A gold deps whose removal reports AFTER the director answers the box, and counts every poll. */
function answeredGoldCanvas(initial: CableLike[], answer: RemoveAnswer, answerAfterMs = 50) {
    let edges = [...initial];
    let polls = 0;
    const deps: DisconnectDeps = {
        getEdges: () => [...edges],
        removeEdges: (ids) => new Promise<RemoveAnswer>((resolve) => {
            setTimeout(() => {                       // the director's click, a moment later
                if (answer === 'cut') edges = edges.filter(e => !ids.includes(e.id));
                resolve(answer);
            }, answerAfterMs);
        }),
        waitGone: (a, b, ms = CUT_WAIT_MS) => { polls++; return makeWaiter(() => [...edges])(a, b, ms); },
    };
    return { deps, polls: () => polls };
}

const pictureCable = (id = 'e1'): CableLike => ({ id, source: 'pic-1', target: 'segment-sA', sourceHandle: 'image-out', targetHandle: 'pictures' });
const goldCable = (id = 'edge-seq-0'): CableLike => ({ id, source: 'shot-0', target: 'shot-1', sourceHandle: 'sequence-out', targetHandle: 'sequence-in' });

describe('cutCableBetween — cut the cable(s) between two cards (t_3cfafcfc)', () => {
    it('a card pair with NO cable → refusal, names it, nothing to cut', async () => {
        const c = fakeCanvas([pictureCable()]);
        const r = await cutCableBetween('shot-0', 'shot-9', c.deps);
        expect(r.ok).toBe(false);
        expect(r.message).toBe('There is no cable between those cards.');
        expect(c.edges()).toHaveLength(1); // untouched
    });

    it('missing ids → a loud refusal (never a guessed pair)', async () => {
        const c = fakeCanvas([pictureCable()]);
        const r = await cutCableBetween('', 'segment-sA', c.deps);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/sourceNodeId and targetNodeId/);
    });

    it('a PICTURE cable cut → the edge is GONE and ok:true names the cut', async () => {
        const c = fakeCanvas([pictureCable('e-pic'), goldCable('edge-seq-0')]);
        const r = await cutCableBetween('pic-1', 'segment-sA', c.deps);
        expect(r.ok).toBe(true);
        expect(r.meaning).toBe('picture');
        expect(r.message).toMatch(/picture cable/);
        expect(c.edges().map(e => e.id)).toEqual(['edge-seq-0']); // the other cable is untouched
    });

    it('a SOUND cable cut resolves meaning "sound" (the shared path un-links the shot)', async () => {
        const c = fakeCanvas([{ id: 'e-snd', source: 'soundNode-1', target: 'segment-sA', sourceHandle: 'audio-out', targetHandle: 'audio-in' }]);
        const r = await cutCableBetween('soundNode-1', 'segment-sA', c.deps);
        expect(r.ok).toBe(true);
        expect(r.meaning).toBe('sound');
        expect(c.edges()).toHaveLength(0);
    });

    it('GOLD cut + the user answers NO → nothing changed, ok:false "Nothing cut — you said no."', async () => {
        const c = fakeCanvas([goldCable('edge-seq-0')], { goldAnswer: false });
        const r = await cutCableBetween('shot-0', 'shot-1', c.deps);
        expect(r.ok).toBe(false);
        expect(r.message).toBe('Nothing cut — you said no.');
        expect(c.asked).toHaveLength(1);            // the shared path STILL asked first
        expect(c.edges()).toHaveLength(1);          // and NOTHING was cut
    });

    it('GOLD cut + the user answers YES → the cable is gone, ok:true', async () => {
        const c = fakeCanvas([goldCable('edge-seq-0')], { goldAnswer: true });
        const r = await cutCableBetween('shot-0', 'shot-1', c.deps);
        expect(r.ok).toBe(true);
        expect(r.meaning).toBe('timeline');
        expect(r.message).toMatch(/gold timeline cable/);
        expect(c.edges()).toHaveLength(0);
    });

    it('a removal that does NOT stick is ok:false — never a green lie', async () => {
        // The shared path is handed the ids but the cable never leaves (a rolled-back / pruned edge).
        // A deps that cannot report the answer falls back to the verify-wait — and that wait times out.
        const deps: DisconnectDeps = {
            getEdges: () => [pictureCable('e1')],
            removeEdges: () => { /* nothing applies */ },
            // A tiny budget so the test doesn't wait the real 1500 ms — it must time out, loudly.
            waitGone: (a, b) => makeWaiter(() => [pictureCable('e1')], undefined, (fn, ms) => { setTimeout(fn, ms); }, 1)(a, b, 20),
        };
        const r = await cutCableBetween('pic-1', 'segment-sA', deps);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/still there/);
    });
});

/* ═══════════════════════════════════════════════════════════════
   t_78a09fed — A "NO" ANSWERS AT ONCE (never after the 120 s poll).

   A gold cable's removal only resolves AFTER the director answers StoryTown's own
   box, and that promise IS the answer. Polling "is the cable gone?" cannot tell a No
   from a Yes — a No leaves the cable drawn BY DESIGN — so the door would burn the
   whole CUT_WAIT_MS and the AD would look frozen. These tests drive the REAL body
   with fake timers: the wall clock never moves, so ANY wait is a failure.
   ═══════════════════════════════════════════════════════════════ */
describe('cutCableBetween — the removal REPORTS the answer (t_78a09fed)', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('a gold NO resolves at once — under 1 s, with fake timers and a 120 s wait budget', async () => {
        // The removal only hands back 'refused' when the director clicks No.
        const c = fakeCanvas([goldCable('edge-seq-0')], { goldAnswer: false, report: true });
        const r = await cutCableBetween('shot-0', 'shot-1', c.deps);
        expect(r).toEqual({ ok: false, message: 'Nothing cut — you said no.' });
        expect(c.asked).toHaveLength(1);  // the shared path STILL asked first
        expect(c.edges()).toHaveLength(1); // and NOTHING was cut
        // Zero fake ms have passed: the answer came from the removal, not from a poll.
        expect(vi.getTimerCount()).toBe(0);
    });

    it('a No answers at once even when the wait would NEVER resolve (the AD is not left hanging)', async () => {
        // The AD's door: a gold cable said No to, and the removal reports 'refused' only then. The
        // poll can NEVER resolve here (the cable is drawn on purpose, and its budget is the full
        // 120 s) — so the answer can only arrive through the report, which is the whole fix.
        const deps = silentCanvas([goldCable('edge-seq-0')]);
        let answered: Awaited<ReturnType<typeof cutCableBetween>> | null = null;
        const p = cutCableBetween('shot-0', 'shot-1', deps).then(r => { answered = r; return r; });

        // Zero fake ms: the door has not answered yet, so the cut is correctly still waiting.
        await vi.advanceTimersByTimeAsync(0);
        expect(answered).toBeNull();
        // The director clicks No — the removal's own promise settles, and so does the cut.
        deps._answer?.('refused');
        const r = await p;
        expect(r).toEqual({ ok: false, message: 'Nothing cut — you said no.' });
        expect(vi.getTimerCount()).toBe(0); // never a single poll — no 120 s stare
    });

    it('a gold YES reports "cut" and the cable is verified gone (the last `waitGone` is spent)', async () => {
        const c = answeredGoldCanvas([goldCable('edge-seq-0')], 'cut', 50);
        const p = cutCableBetween('shot-0', 'shot-1', c.deps);
        await vi.advanceTimersByTimeAsync(50);   // the director clicks Yes
        const r = await p;
        expect(r.ok).toBe(true);
        expect(r.meaning).toBe('timeline');
        expect(r.message).toMatch(/gold timeline cable/);
        expect(c.polls()).toBe(1);               // verified gone — never a green lie about a drawn cable
    });

    it('a gold NO reports "refused" and the poll is NEVER reached', async () => {
        const c = answeredGoldCanvas([goldCable('edge-seq-0')], 'refused', 50);
        const p = cutCableBetween('shot-0', 'shot-1', c.deps);
        await vi.advanceTimersByTimeAsync(50);   // the director clicks No
        const r = await p;
        expect(r).toEqual({ ok: false, message: 'Nothing cut — you said no.' });
        expect(c.polls()).toBe(0);               // the answer arrived first — no 120 s stare
    });

    it('a deps that cannot report still works (the user’s own gesture keeps its old path)', async () => {
        const c = fakeCanvas([pictureCable('e-pic')], { report: false });
        const r = await cutCableBetween('pic-1', 'segment-sA', c.deps);
        expect(r.ok).toBe(true);
        expect(c.edges()).toHaveLength(0);
    });
});

describe('cableMeaning / cableWord — the meaning is read off the handles, never position', () => {
    it('names each cable family', () => {
        expect(cableMeaning({ sourceHandle: 'sequence-out', targetHandle: 'sequence-in' })).toBe('timeline');
        expect(cableMeaning({ sourceHandle: 'audio-out', targetHandle: 'audio-in' })).toBe('sound');
        expect(cableMeaning({ sourceHandle: 'image-out', targetHandle: 'pictures' })).toBe('picture');
        expect(cableMeaning({ sourceHandle: 'text-out', targetHandle: 'prompt-in' })).toBe('prompt');
        expect(cableMeaning({ sourceHandle: 'x', targetHandle: 'y' })).toBe('x→y');
    });
    it('the cut sentence uses the cable’s own word', () => {
        expect(cableWord('timeline')).toMatch(/gold timeline cable/);
        expect(cableWord('sound')).toMatch(/green sound cable/);
        expect(cableWord('picture')).toMatch(/picture cable/);
    });
});

describe('makeWaiter — bounded, never hangs', () => {
    it('resolves true the moment the cable is gone', async () => {
        let edges: CableLike[] = [pictureCable('e1')];
        const wait = makeWaiter(() => edges, undefined, (fn, ms) => { setTimeout(fn, ms); }, 1);
        const p = wait('pic-1', 'segment-sA', 500);
        setTimeout(() => { edges = []; }, 5);   // the cable goes away a tick later
        expect(await p).toBe(true);
    });

    it('resolves false after the budget instead of waiting forever', async () => {
        const wait = makeWaiter(() => [pictureCable('e1')], undefined, (fn, ms) => { setTimeout(fn, ms); }, 1);
        expect(await wait('pic-1', 'segment-sA', 20)).toBe(false);
    });

    it('the DEFAULT budget is human-scale — a gold cut awaits the ask-first box before it removes', () => {
        // A 1.5 s-ish default would time out while the user reads the box and lie "you said no".
        expect(CUT_WAIT_MS).toBeGreaterThanOrEqual(60_000);
    });
});

/* ── Source contract: the canvas registers the door on the SAME path the user's gesture uses ── */
describe('the canvas registers the cut door (t_3cfafcfc)', () => {
    const graph = read('components/vpb/MuybridgeNodeGraph.tsx');
    const handle = read('components/vpb/ltx/muybridge-handle.ts');

    it('muybridge-handle.ts owns registerCanvasDisconnector / getCanvasDisconnector', () => {
        expect(handle).toContain('export function registerCanvasDisconnector');
        expect(handle).toContain('export function getCanvasDisconnector');
        expect(handle).toContain("disconnectNodesOnCanvas");
    });

    it('the canvas registers the door AND clears it on unmount', () => {
        // The registered wrapper hands the ids to the ONE body (never a second removal).
        expect(graph).toMatch(/registerCanvasDisconnector\(\(sourceNodeId, targetNodeId\) => cutCableBetween\(/);
        expect(graph).toMatch(/registerCanvasDisconnector\(null\)/);
    });

    it('the cut runs the SAME `handleEdgesChange` the user’s click uses (never a copy)', () => {
        // The registered wrapper calls the shared removal through the current-closure ref.
        expect(graph).toContain('handleEdgesChangeRef.current(changes, report)');
        expect(graph).toContain('handleEdgesChangeRef.current([c])');
        // (t_942a0de1) The user's gesture path still exists and IS that same callback — the
        // clause is now "a PLAIN click" (owner: "if I click the cable, that should cut the
        // cable"), so the old `if (event.shiftKey || event.altKey)` guard is GONE. The card
        // is: the onEdgeClick door hands the clicked edge's id to `handleEdgesChange` with no
        // key test in front of it.
        const clickDoor = graph.slice(
            graph.indexOf('onEdgeClick='),
            graph.indexOf('onEdgeContextMenu='),
        );
        expect(clickDoor, 'the click door must exist').not.toBe('');
        expect(clickDoor).toMatch(/handleEdgesChange\(\[\{ type: 'remove', id: edge\.id \}\]/);
        expect(clickDoor, 'a plain click must NOT be gated on Shift/Alt').not.toMatch(/shiftKey|altKey/);
    });

    it('the door REPORTS the answer so a "No" never waits (t_78a09fed)', () => {
        // The shared path answers on the director's click — 'refused' on a No — and the wrapper's
        // removal promise resolves with it, so `cutCableBetween` can refuse AT ONCE.
        expect(graph).toMatch(/handleEdgesChange = useCallback\(\(changes: EdgeChange\[\], report\?: \(answer: EdgeChangeAnswer\) => void\)/);
        expect(graph).toMatch(/if \(!\(await confirmOffTimeline\(`Take shot \$\{label\} off the timeline\?`\)\)\) \{\s*\n\s*report\?\.\('refused'\)/);
        expect(graph).toMatch(/return new Promise<'cut' \| 'refused'>\(\(resolve\) => \{\s*\n\s*reportAnswer = resolve;\s*\n\s*handleEdgesChangeRef\.current\(changes, report\);/);
    });

    it('the shared path still asks for gold and un-links sound — the door inherits both', () => {
        expect(graph).toContain('Take shot ${label} off the timeline?');
        expect(graph).toContain('unlinkShots(victims, Date.now(), facts)');
    });

    it('no second removal path — the door never calls setEdges/filter itself', () => {
        // Between the registration of the disconnector and its return, there must be no raw edge write.
        const i = graph.indexOf('registerCanvasDisconnector(cutCableBetween');
        const block = graph.slice(i, graph.indexOf('return () => {', i));
        expect(block).not.toContain('setEdges');
        expect(block).not.toContain('.filter(e => e.id');
    });
});
