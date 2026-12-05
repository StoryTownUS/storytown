/* ═══════════════════════════════════════════════════════════════
   AD honesty point 7 — every tool that DESTROYS the director's work ASKS FIRST.

   The ask-first gate lives in ad-executor.ts: a `reversible` tool with a
   `destroys(args)` hook stops with `needs-approval` unless the director
   approves; a `costly` tool ALWAYS stops. So the contract a future tool
   must not be able to dodge:

     1. Say a danger word (delete / remove / clear / cut / overwrite / replace /
        wipe / take off / close gap / disconnect) in your key, label or
        description → you MUST be costly (always asks) OR define destroys().
        Tools that merely mention the words (read-only actions, or prose about
        another tool) sit in an explicit ALLOW list — one-line reason each.
     2. The ask-first deletes in ad-delete-tools.ts return a REAL plain-words
        question from destroys() when handed a valid arg — the words name what
        goes and the door back (Ctrl+Z).
     3. No AD source file pops the browser's grey box (window.confirm) — the
        AD asks on its own card, never with a freezing page dialog.
     4. The guard ITERATES AD_TOOLS — a future tool cannot slip through by
        staying off a list; only the ALLOW list is hand-written, and it must
        name tools that still exist.

   When a rule fails on TODAY'S code, the case is marked it.fails with a
   comment naming the tool (counted as a found gap, suite still green) —
   Axon fixes AD code; this test only guards. When the fix lands, the
   it.fails case turns RED: remove it from KNOWN_GAPS and let the rule go green.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import {
    AD_DELETE_TOOLS,
    deleteFromTimeline,
    deleteStoryboardShot,
    deleteBibleCard,
    deleteGap,
} from '@/lib/assistant-director/ad-delete-tools';
import { bringSoundToTimeline } from '@/lib/assistant-director/ad-muybridge-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { registerMuybridgeReader, buildTimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { useProjectStore } from '@/stores/project-store';
import { useWritingStore } from '@/stores/story-store';

/* ── The danger words, as one stem matcher ─────────────────────────────────── */
const DANGER_STEMS =
    /\b(?:delet|remov|clear|cutoff?s?|cut(?:s|ting)?|overwrit|overwr(?:ote|itten)|replac|wipe|tak(?:e|es|en)\s+off|clos(?:e|es|ed|ing)\s+(?:the\s+|a\s+)?gap|disconnect)\w*/gi;

/** The danger words found in a tool's key / label / description. */
const dangerWordsIn = (t: { key: string; label: string; description: string }): string[] => {
    const found = new Set<string>();
    for (const field of [t.key, t.label, t.description] as const) {
        for (const m of field.matchAll(DANGER_STEMS)) found.add(m[0].toLowerCase());
    }
    return [...found];
};

/* ── ALLOW list — tools that say a danger word but need NO destroys() ────────
   One-line reason each. Checked against AD_TOOLS so a rename/removal fails
   HERE instead of silently dropping the guard. */
const ALLOWED_NO_DESTROYS: Record<string, string> = {
    setShotCameraInRoom: '"clear-end" = a still shot again with the camera kept at its start — nothing is deleted; Ctrl+Z puts the move back (previs-2b 2026-11-30)',
    removePersonStep: 'one step of one character in one shot (a time + a movement) — no picture, no file; Ctrl+Z puts it back (previs-2c-steps 2026-11-30)',
    removeCameraKey: 'one middle camera key of one shot (a time + a pose) — no picture, no file; Ctrl+Z puts it back (previs-2c-steps 2026-11-30)',
    keepShotTake: 'Keep selected HIDES the other takes under Older takes — says "never deleted"; setShotTake brings one back (leftovers-ad 2026-11-26)',
    // The door it calls (the scene header's Clear) asks with StoryTown's own red box — a second ask would double-ask (Axon 2026-10-26).
    clearScenePictures: 'its door (scene header Clear via vpb-scene-clear-door) asks by itself with the red box — a destroys() here would double-ask',
    // The canvas's gold-cut path asks "Take shot B off the timeline?" inside handleEdgesChange.
    disconnectNodes: 'the canvas gold-cut door (handleEdgesChange → confirmOffTimeline) asks "Take shot B off the timeline?" itself — destroys() would double-ask',
    // Overwrite mode asks inside the send door with the EXACT cover count.
    sendShotsToTimeline: 'overwrite mode asks inside the send door with the exact cover count — a destroys() guess would double-ask',
    // Read-only: opening the app's own Import window; nothing lands until the director clicks Import; 'cut' is an example FILE NAME.
    importTimeline: "opens the editor's own Import window — nothing lands until the director clicks Import; the 'cut' is an example file name (cut.xml)",
    // Read-only navigation / view: brings a card into view; "nothing is deleted" is the tool's own guarantee.
    showShot: 'navigation only (bring a card into view) — the words are its own "nothing is deleted" guarantee',
    // Read-only: lists the play order; the word appears as prose ("not clear which kind they mean").
    readPlayOrder: 'look-only; "clear" appears as prose — "not clear which kind they mean"',
    // The words describe the guarantee AGAINST replacing (never replaces a wired picture; refuses loudly when a port is taken).
    setSegmentPicture: 'ADD, NEVER OVERRIDE — the words describe the guarantee against replacing; a taken port refuses loudly',
    // ADD-NEVER-OVERRIDE: pieces land on a NEW muted track; 'cut' is the editing sense (split the music into shots).
    cutMusicIntoShots: 'ADD, NEVER OVERRIDE — pieces land on a NEW muted track, never moving/trimming/replacing the director\'s clips; "cut" is the editing sense',
    // Additive: places a green sound card (one undo step); "razor-cut" names a KIND of clip.
    sendSoundToCanvas: 'additive (places a sound card, one undo step); "razor-cut" names a kind of clip',
    // Prose about another tool: the example steps quote deleteStoryboardShot; planJob itself "changes nothing".
    planJob: 'the words are EXAMPLE steps quoting another tool; planJob itself changes nothing',
    // Reversibility prose: the scene CAN be deleted by the director — describes undoability, not an action.
    addScene: 'the words are reversibility prose ("the scene can be deleted"), not an action this tool takes',
    // Settings knob: clearing the Look recipe is instantly re-applied from the saved presets; nothing rendered is touched.
    setFilmLook: 'clears a SETTING (the Look recipe) — instantly re-applied from saved presets, nothing rendered touched',
    // Settings knob: removing the spend cap makes the AD ask MORE (the guard-rail), not less.
    setProjectBudget: 'the words describe lifting the spend cap (a guard-rail setting) — removing it makes the AD ask before MORE calls',
    // Same action as the canvas's Arrange button: "Moves cards ONLY… never deletes or re-renders anything".
    arrangeCanvas: 'moves cards only (the Arrange button\'s own action) — its own words: never deletes or re-renders anything',
    // Same action as the shot box's right-click Unlink (no ask there): detaches wiring; its own words: "Nothing is deleted and nothing is made".
    unlinkShot: 'mirrors the app\'s own right-click Unlink (no ask there); its own words: "Nothing is deleted and nothing is made"',
    clearInOut: 'clears the In / Out MARKS only (the Mark menu\'s Clear In/Out, no ask there) — every clip stays',
    // AD-DOOR-3: the director's own file-picker click IS the decision (clip menu Replace… has no ask either); Ctrl+Z puts the old clip back.
    replaceClipFromDisk: 'puts the director\'s own "Pick the file…" button up — nothing changes until they pick (the clip menu\'s Replace… asks nothing either); Ctrl+Z puts it back',
    // "Replace Character" is the NAME of the card it adds; adding a card replaces nothing.
    addPictureToolCard: 'adds a tool card only; "Replace Character" is the card\'s name, nothing is replaced',
    // clip-relink: owner spec — no delete warning, no clip is deleted; it drops ONLY an empty duplicate card (no prompt / model / versions), refuses any card with work, one Ctrl+Z.
    relinkShotClip: 'the card\'s own "Give this shot a clip…" (no ask there): no clip is deleted; drops only an EMPTY duplicate card, refuses one with work; one Ctrl+Z',
};

/* ── KNOWN GAPS — tools that violate rule 1 TODAY (Axon fixes the AD code) ───
   Each gets an it.fails case below naming the tool; the generic rule-1 sweep
   ignores them so the suite stays green while the gap is on the books. */
const KNOWN_GAPS: Record<string, string> = {
    // action:'replace' DELETES the director's timeline clip (door does actions.deleteClips) with no destroys() and no app-side ask.
    // (bringSoundToTimeline fixed by Axon 2026-10-26: destroys() asks when action='replace'.)
};

/* ══ Rule 1 — a danger-word tool is costly OR defines destroys ═══════════════ */

describe('Rule 1 — every AD tool that sounds destructive asks first', () => {
    it('any tool whose key/label/description says a danger word is costly or defines destroys()', () => {
        const offenders: string[] = [];
        for (const t of AD_TOOLS) {
            if (!dangerWordsIn(t).length) continue;
            if (ALLOWED_NO_DESTROYS[t.key]) continue;
            if (KNOWN_GAPS[t.key]) continue; // on the books as it.fails below
            if (t.classification === 'costly') continue; // costly always asks (executor gate)
            if (t.destroys) continue;                    // free + destroys → asks through the gate
            offenders.push(`${t.key} [${t.classification}] (${dangerWordsIn(t).join(', ')})`);
        }
        expect(
            offenders,
            `ask-first holes — these reversible tools say a danger word, define no destroys(), and are neither allow-listed nor on the books:\n  ${offenders.join('\n  ')}`,
        ).toEqual([]);
    });

    it('the ALLOW list names REAL tools (a rename or removal fails here, not silently)', () => {
        const keys = new Set(AD_TOOLS.map((t) => t.key));
        for (const [k, reason] of Object.entries(ALLOWED_NO_DESTROYS)) {
            expect(keys.has(k), `ALLOW-listed tool "${k}" is gone from AD_TOOLS — re-check it (${reason})`).toBe(true);
        }
    });

    it('allowed tools really are free (the ALLOW list is for reversible tools only)', () => {
        for (const k of Object.keys(ALLOWED_NO_DESTROYS)) {
            const t = AD_TOOLS.find((x) => x.key === k)!;
            expect(t.classification, `${k} is allow-listed but classified "${t.classification}" — costly tools never need the list`).toBe('reversible');
        }
    });

    it('the scan is not vacuous — danger words DO appear in the registry', () => {
        const matched = AD_TOOLS.filter((t) => dangerWordsIn(t).length).map((t) => t.key);
        expect(matched.length, 'no tool matched the danger words — the guard regex is broken').toBeGreaterThanOrEqual(10);
    });

    // Was a FOUND GAP (glmdev): now bringSoundToTimeline asks when action === 'replace', never on add-new-track.
    it('bringSoundToTimeline asks before replace, and only then', () => {
        expect(bringSoundToTimeline.destroys?.({ nodeId: 'n', action: 'replace' })).toMatch(/Replace.*Ctrl\+Z/);
        expect(bringSoundToTimeline.destroys?.({ nodeId: 'n' })).toBeNull();
        const t = AD_TOOLS.find((x) => x.key === 'bringSoundToTimeline')!;
        expect(t.classification === 'costly' || !!t.destroys, 'bringSoundToTimeline is reversible with no destroys — its action:"replace" deletes the old timeline clip ungated').toBe(true);
    });
});

/* ══ Rule 2 — the ask-first deletes return a REAL question ═══════════════════ */

const snap = () =>
    ({
        segments: [{ id: 's1', start: 0, end: 5 }],
        clips: [
            { id: 'c1', kind: 'video', name: 'Opening', trackId: 'v1', trackName: 'V1', start: 0, end: 4 },
            { id: 'c2', kind: 'video', name: 'Pier', trackId: 'v1', trackName: 'V1', start: 6, end: 10 },
        ],
    }) as unknown as ReturnType<typeof buildTimelineSnapshot>;

describe('Rule 2 — the delete tools ask with a plain-words question (destroys → words, not null)', () => {
    beforeEach(() => {
        useProjectStore.getState().newProject('Ask-first guard');
    });
    afterEach(() => {
        registerMuybridgeReader(null);
    });

    it('deleteFromTimeline names the timeline shot and the door back (gap stays, Ctrl+Z)', () => {
        registerMuybridgeReader(() => snap());
        const q = deleteFromTimeline.destroys!({ shotIds: 's1' });
        expect(typeof q).toBe('string');
        expect(q!).toMatch(/timeline Shot A \(0–5 s\)/);
        expect(q!).toMatch(/gap/);
        expect(q!).toMatch(/Ctrl\+Z/);
    });

    it("deleteFromTimeline STILL asks when Muybridge is closed — 'I can't see it. Delete anyway?'", () => {
        const q = deleteFromTimeline.destroys!({ shotIds: 's1' });
        expect(q).toMatch(/Muybridge isn't open/);
        expect(q).toMatch(/Delete anyway\?/);
    });

    it("deleteStoryboardShot asks with the board's own code (1A) and its picture", () => {
        const st = useProjectStore.getState();
        const sceneId = st.addScene('INT. KITCHEN - DAY').id;
        const row = useProjectStore.getState().addShotRow(sceneId, 'Maya opens the fridge');
        const q = deleteStoryboardShot.destroys!({ shotId: row.id });
        expect(q).toMatch(/Storyboard Shot 1A \("Maya opens the fridge"\)/);
        expect(q).toMatch(/picture goes with it/);
        expect(q).toMatch(/Ctrl\+Z/);
    });

    it('deleteBibleCard asks, naming the card type and name', () => {
        const e = useProjectStore.getState().addBibleEntity('character', 'Maya');
        const q = deleteBibleCard.destroys!({ cardId: e.id });
        expect(q).toMatch(/Delete the character card "Maya"/);
        expect(q).toMatch(/Ctrl\+Z/);
    });

    it('deleteGap asks, naming the track, the span, and the slide-left', () => {
        registerMuybridgeReader(() => snap());
        const q = deleteGap.destroys!({ track: 'V1', start: 4, end: 6 });
        expect(q).toMatch(/gap on V1 from 4 to 6 s/);
        expect(q).toMatch(/slides left by 2 s/);
        expect(q).toMatch(/Ctrl\+Z/);
    });

    it('ALL of them: a valid arg yields a NON-EMPTY question string — never null, never ""', () => {
        const st = useProjectStore.getState();
        const sceneId = st.addScene('INT. HALL - NIGHT').id;
        const row = useProjectStore.getState().addShotRow(sceneId, 'Ken waits');
        const card = st.addBibleEntity('location', 'The Hall');
        registerMuybridgeReader(() => snap());
        const asks: Array<[string, string | null | undefined]> = [
            ['deleteFromTimeline', deleteFromTimeline.destroys!({ shotIds: 's1' })],
            ['deleteStoryboardShot', deleteStoryboardShot.destroys!({ shotId: row.id })],
            ['deleteBibleCard', deleteBibleCard.destroys!({ cardId: card.id })],
            ['deleteGap', deleteGap.destroys!({ track: 'V1', start: 4, end: 6 })],
        ];
        for (const [key, q] of asks) {
            expect(q, `${key}.destroys(valid args) returned ${q === null ? 'null' : typeof q} — the ask-first gate would NOT fire`).toBeTruthy();
            expect(q!.length, `${key}.destroys returned an empty/near-empty question`).toBeGreaterThan(10);
            expect(q!, `${key}'s question must ask the director`).toContain('?');
        }
    });

    it('updateShotAction asks when it would replace a shot\'s existing words (H3 KR-10: whoever wrote them)', () => {
        const st = useProjectStore.getState();
        const sceneId = st.addScene('INT. KITCHEN - DAY').id;
        const row = useProjectStore.getState().addShotRow(sceneId, 'Maya opens the fridge');
        useProjectStore.getState().updateShotRow(row.id, { action: 'Maya opens the fridge slowly', source: 'user' });
        const q = AD_TOOLS.find((t) => t.key === 'updateShotAction')!.destroys!({ shotId: row.id, action: 'A different action entirely' });
        expect(q).toMatch(/Now: “Maya opens the fridge slowly” New: “A different action entirely”/);
        // An unknown id (or the same text) is nothing to ask about → null, not a nag.
        expect(AD_TOOLS.find((t) => t.key === 'updateShotAction')!.destroys!({ shotId: row.id, action: 'Maya opens the fridge slowly' })).toBeNull();
        expect(AD_TOOLS.find((t) => t.key === 'updateShotAction')!.destroys!({ shotId: 'nope', action: 'x' })).toBeNull();
    });

    it('ingestBeatsheet asks in replace mode only, counting the beats it would delete', () => {
        useProjectStore.getState().newProject('Ask-first guard');
        const pid = useProjectStore.getState().project!.id;
        useWritingStore.getState().loadForProject(pid);
        useWritingStore.getState().addBeat('Beat one');
        useWritingStore.getState().addBeat('Beat two');
        const sheet = getADTool('ingestBeatsheet')!;
        const q = sheet.destroys!({ mode: 'replace', text: 'irrelevant here' });
        expect(q).toMatch(/Replace your 2 existing story beats/);
        expect(q).toMatch(/will be deleted/);
        // Append never deletes → no ask.
        expect(sheet.destroys!({ mode: 'append', text: 'irrelevant here' })).toBeNull();
    });

    it('the executor holds a delete BEFORE it runs (needs-approval; nothing is gone)', async () => {
        const st = useProjectStore.getState();
        const card = st.addBibleEntity('character', 'Maya');
        const out = await executeADTool({ tool: 'deleteBibleCard', args: { cardId: card.id } });
        expect(out.status).toBe('needs-approval');
        expect(useProjectStore.getState().project!.bibleEntities.some((b) => b.id === card.id)).toBe(true);
    });

    it('every ask-first delete is IN the registry through AD_DELETE_TOOLS (no side-list drift)', () => {
        const keys = new Set(AD_TOOLS.map((t) => t.key));
        for (const t of AD_DELETE_TOOLS) expect(keys.has(t.key), `${t.key} is in AD_DELETE_TOOLS but not in AD_TOOLS`).toBe(true);
    });
});

/* ══ Rule 3 — no browser box anywhere in the AD module ═══════════════════════ */

/** window.confirm / window.alert / bare confirm( / alert( — but NOT askConfirm(, not onConfirm. */
function nativeBoxSites(source: string): string[] {
    const hits: string[] = [];
    source.split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '');
        if (/\bwindow\.(confirm|alert)\s*\(/.test(code)) hits.push(`${i + 1}: ${line.trim()}`);
        else if (/(?<![.\w$])(confirm|alert)\s*\(/.test(code)) hits.push(`${i + 1}: ${line.trim()}`);
    });
    return hits;
}

describe('Rule 3 — the AD never asks with the browser box (its own card only)', () => {
    const DIR = join(__dirname, '..', 'lib', 'assistant-director');
    const files: string[] = [];
    const walk = (d: string) => {
        for (const f of readdirSync(d, { withFileTypes: true })) {
            const p = join(d, f.name);
            if (f.isDirectory()) walk(p);
            else if (/\.(ts|tsx)$/.test(f.name)) files.push(p);
        }
    };
    walk(DIR);

    it('zero window.confirm / confirm( / alert( calls in the whole AD module tree', () => {
        const hits = files.flatMap((f) => nativeBoxSites(readFileSync(f, 'utf8')).map((l) => `${f.replace(DIR + '/', '')}: ${l}`));
        expect(hits, 'a native browser box crept back into the AD lane — the AD asks on its own card').toEqual([]);
    });

    it('the scan is not vacuous — it covered the AD module files', () => {
        expect(files.length, 'no AD source files were found to scan').toBeGreaterThan(20);
    });
});

/* ══ Rule 4 — a future tool cannot slip through ══════════════════════════════ */

describe('Rule 4 — the guard iterates the REGISTRY, not a hand list', () => {
    it('AD_TOOLS keys are unique (identity is by key, so the guard covers every tool exactly once)', () => {
        const dupes = AD_TOOLS.map((t) => t.key).filter((k, i, a) => a.indexOf(k) !== i);
        expect(dupes, 'duplicate tool keys — identity by key, never array position').toEqual([]);
    });

    it('every registry entry has a classification the gate understands', () => {
        const bad = AD_TOOLS.filter((t) => t.classification !== 'reversible' && t.classification !== 'costly').map((t) => t.key);
        expect(bad, 'unknown classification — the executor cannot gate it').toEqual([]);
    });

    it('every reversible destroys() hook survives junk args (a crashing hook would break the gate)', () => {
        const throwers: string[] = [];
        for (const t of AD_TOOLS) {
            if (t.classification !== 'reversible' || !t.destroys) continue;
            try {
                t.destroys({ definitelyNotAnArg: 1 });
            } catch {
                throwers.push(t.key); // the executor catches, but the hook must tolerate junk on its own
            }
        }
        expect(throwers, 'destroys() hooks that THROW on junk args (the executor asks-rather-than-risks, but a crashing hook is a bug)').toEqual([]);
    });
});
