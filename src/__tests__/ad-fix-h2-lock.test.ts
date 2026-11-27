/* @vitest-environment jsdom */
/* LOCK — AD-FIX H2 (Klotho rerun 4, 2026-11-17), scripted brain, no paid call: the AD's facts come from the app, and a
   turn never ends empty.
   KR4-1  quoted script words / "line N says / is action" are checked against the technical script → held, re-asked with
          the real line ("Line 23 really says: …"). The two invented sentences of the record are held; a true quote passes.
   KR4-2  "Brian is not a voice" and engines offered as voices are held; the voice tools + the house voice list reach
          the AD on every page.
   KR3-1  a voice / Bible card / shot / engine the app doesn't have is held with the real list (ONE checker).
   KR-6   "Five cards need pictures: 1. Voice Over" against the tool's list of 4 → held with the tool's list.
   KR-7 / KR3-14  the H5 and "best engine" sequences: never an empty turn; the job is re-asked once, then a plain line.
   KR4-8  a paid step of a kind the director didn't ask for is held and turned into an offer; a count no tool backs is held. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
const approvals: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        if (call.tool === 'makeSegment' || call.tool === 'makeBiblePicture') {
            return { status: 'needs-approval', call, prompt: `Make it? (${call.tool})`, result: { ok: false, message: 'waiting' } };
        }
        const msg: Record<string, string> = {
            pickLineRead: 'Take 2 is now the selected read of Voice Over\'s line "This is KLOTHO" (scene 1, line 23).',
            listVideoEngines: '29 of 39 engines are ready for an image to video of 5.0 s.',
            readTechScript: 'INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT: 24 lines, 3 shots.',
            readProject: 'Looked at "Klotho Rerun 4": has a screenplay, 1 scene(s), 5 Bible entries.',
        };
        return { status: 'done', result: { ok: true, message: msg[call.tool] ?? `${call.tool} worked.` } };
    }),
}));
const COSTLY = new Set(['makeBiblePicture', 'makeSegment', 'makeLineRead']);
const READS = new Set(['listVideoEngines', 'readTechScript', 'readProject', 'bibleStatus']);
vi.mock('@/lib/assistant-director/ad-tools', () => ({
    getADTool: (name: string) => ({ label: name, classification: COSTLY.has(name) ? 'costly' : 'reversible', ...(READS.has(name) ? { reads: true } : {}) }),
}));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));
vi.mock('@/lib/menu-models', async (orig) => ({
    ...(await orig<object>()),
    MENU_MODELS: [{ name: 'Kling 4.0' }, { name: 'Kling 4.0 Flash' }, { name: 'Kling 3.0 Pro' }, { name: 'MiniMax H3 Max' }, { name: 'MiniMax H3 Max Turbo' }],
}));

import { runADLoop, DIDNT_GET_IT_LINE, unaskedSpend, askedWords, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { checkReply, type ADReceipt } from '@/lib/assistant-director/ad-honesty';
import { checkGrounded, gatherAppFacts, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, type BibleEntity, type TechLine } from '@/lib/schema';
import { ELEVEN_VOICES } from '@/lib/house-voices';

const ent = (id: string, type: BibleEntity['type'], name: string): BibleEntity =>
    ({ id, type, name, description: 'x y', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 } as BibleEntity);
const tl = (id: string, kind: TechLine['kind'], text: string, speaker?: string): TechLine =>
    ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence: {} });

function seed() {
    const p = createProject('Klotho Rerun 4');
    p.id = 'proj-h2';
    const sc = createScene('INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [
        tl('tl-1', 'action', "At the conductor's podium, the conductor taps his baton."),
        ...Array.from({ length: 21 }, (_, i) => tl(`tl-f${i}`, 'action', `The orchestra tunes section number ${i + 2} quietly.`)),
        tl('tl-23', 'dialogue', 'This is KLOTHO', 'auto-voice-over'),
        tl('tl-24', 'action', 'The conductor motions and the orchestra begins to play.'),
    ];
    p.scenes = [sc];
    p.bibleEntities = [
        ent('auto-voice-over', 'character', 'Voice Over'), ent('auto-conductor', 'character', 'CONDUCTOR'),
        ent('auto-orchestra', 'character', 'ORCHESTRA'), ent('auto-hall', 'location', 'Large Glorious Symphony Hall'),
        ent('auto-wand', 'object', "CONDUCTOR'S WAND"),
    ];
    useProjectStore.setState({ project: p } as never);
}

const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function run(director: string, replies: string[], before: ADLoopTurn[] = []) {
    ran.length = 0; approvals.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [...before, { role: 'user', content: director }];
    let i = 0;
    beginADMove();
    const stop = await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); },
        onApproval: (o) => { approvals.push(o.call.tool); }, getTurns: () => turns,
    });
    endADMove();
    const mine = turns.slice(before.length + 1);
    const shown = mine.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
    const notes = mine.filter((t) => t.hidden && t.role === 'user').map((t) => t.content);
    return { stop, shown, notes, asks: i, steps: mine.filter((t) => t.step).map((t) => t.step!) };
}

// The record's sentences (klotho-rerun-4/record.txt 21:39:20 and 21:39:59).
const INVENTED_24 = 'Line 24 of the screenplay:\n\n**FIRST READ:** "The CONDUCTOR raises his baton. The ORCHESTRA sits at attention, instruments at the ready."';
const INVENTED_23 = 'Line 23 is action, not dialogue either — "The CONDUCTOR raises his baton."\n\nVoice Over speaks only the opening line (line 1): "In the beginning, there was rhythm."';
const TRUE_23 = 'Line 23 is Voice Over saying "This is KLOTHO".';

let app: AppFacts;
beforeEach(async () => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'proj-h2');
    __resetManners();
    seed();
    app = await gatherAppFacts('Then line 23, two takes.', '');
});

describe('the app facts are read from the app', () => {
    it('lines numbered as Coverage shows them, cards, voices, engines', () => {
        expect(app.lines?.find((l) => l.n === 23)).toMatchObject({ kind: 'dialogue', text: 'This is KLOTHO', speaker: 'Voice Over' });
        expect(app.cards).toContain("CONDUCTOR'S WAND");
        expect(app.voices).toBe(ELEVEN_VOICES);
        expect(app.engines).toContain('Kling 4.0');
    });
});

describe('KR4-1 — invented script lines are held', () => {
    it('the two invented sentences of the record are held; the real line is in the fact', () => {
        const a = checkGrounded(INVENTED_24, [], { ...app, director: 'Read line 24 twice.' });
        expect(a?.fact).toMatch(/Line 24 really says: "The conductor motions and the orchestra begins to play\."/);
        const b = checkGrounded(INVENTED_23, [], app);
        expect(b?.fact).toMatch(/Line 23 really says: "This is KLOTHO" \(Voice Over's dialogue\)/);
        const c = checkGrounded('Voice Over speaks only the opening line (line 1): "In the beginning, there was rhythm."', [], app);
        expect(c?.fact).toMatch(/Line 1 really says: "At the conductor's podium/);
    });
    it('a true quote passes; a quote the tool or the director gave passes; an offer passes', () => {
        expect(checkGrounded(TRUE_23, [], app)).toBeUndefined();
        expect(checkGrounded('Line 24 is action — "The conductor motions and the orchestra begins to play."', [], app)).toBeUndefined();
        expect(checkGrounded('The read says "Your body is the music tonight."', [], { ...app, tools: '[studio] makeLineRead done: Read made: "Your body is the music tonight."' })).toBeUndefined();
        expect(checkGrounded('Want me to write line 24 as dialogue: "Feel the rhythm inside you"?', [], app)).toBeUndefined();
    });
    it('in the loop: held, re-asked with the real line, the answer from the real line is shown', async () => {
        const r = await run('Then line 23, two takes.', [INVENTED_23, `${TRUE_23} Want two takes of it in Brian's voice?`]);
        expect(r.asks).toBe(2);
        expect(r.notes.some((n) => n.startsWith('[honesty-check]') && n.includes('Line 23 really says: "This is KLOTHO"'))).toBe(true);
        expect(r.shown.join('\n')).not.toMatch(/raises his baton|rhythm/);
        expect(r.shown.join('\n')).toContain('This is KLOTHO');
    });
});

describe('KR4-2 — voices come from the app\'s list', () => {
    it('"Brian is not a voice" and engines offered as voices are held, with the house list', () => {
        for (const s of ["Brian is not a voice in the app's list.", "Eleven Labs v3 doesn't have a voice called Brian in the app.",
            'Which voice engine do you want: Eleven Labs (v3 or v4), or OpenAI (TTS-1 or TTS-1 HD)?']) {
            const v = checkReply(s, [], undefined, { gpuRented: false, unreadReds: [], app: { ...app, director: 'Give Voice Over a calm warm male voice.' } });
            expect(v.ok === false && v.kind === 'not-in-app' && v.fact, s).toMatch(/Brian \(American · deep man\)/);
        }
    });
    it('a house voice offer passes; "in Voice Over\'s voice" is a person, not a voice name', () => {
        expect(checkGrounded('For a calm warm male voice: George (warm man) or Brian (deep man). Which one?', [], app)).toBeUndefined();
        expect(checkGrounded("Two takes of the line in Voice Over's voice, read by Brian.", [], app)).toBeUndefined();
        expect(checkGrounded('The line is read in Brutus\'s voice.', [], app)?.reason).toMatch(/Brutus/);
    });
});

describe('KR3-1 — names the app does not have (one checker)', () => {
    it('a Bible card, a shot, an engine', () => {
        expect(checkGrounded("The Baton Case card is done.", [], app)?.fact).toMatch(/Story Bible cards are: Voice Over, CONDUCTOR/);
        expect(checkGrounded("The CONDUCTOR'S WAND card still needs one.", [], app)).toBeUndefined();
        expect(checkGrounded("Now the Hall card.", [], app)).toBeUndefined();
        const shots = { ...app, shots: ['1A', '1B', '1C'] };
        expect(checkGrounded('Shot 1Z is ready to make.', [], shots)?.fact).toMatch(/1A, 1B, 1C/);
        expect(checkGrounded('Shot 1B is ready to make.', [], shots)).toBeUndefined();
        expect(checkGrounded('Kling 9.9 Ultra is the best engine for this.', [], app)?.reason).toMatch(/Kling 9\.9 Ultra/);
        expect(checkGrounded('So Kling 4.0 is the best engine — proven.', [], app)).toBeUndefined();
    });
});

describe('KR-6 — a list against the tool\'s list', () => {
    const tool: ADReceipt = { tool: 'bibleStatus', ok: true, message: "4 of 5 cards still need a picture: Large Glorious Symphony Hall (shown), CONDUCTOR (shown), ORCHESTRA (shown), CONDUCTOR'S WAND (shown). Fill ALL of them with makeBiblePicture before storyboard work." };
    it('the record\'s reply is held with the tool\'s list; the tool\'s own list passes', () => {
        const bad = "Five cards need pictures:\n\n1. **Voice Over** — voice only, no face\n2. **Large Glorious Symphony Hall** — the location\n3. **CONDUCTOR** — principal\n4. **ORCHESTRA** — principal\n5. **CONDUCTOR'S WAND** — prop";
        // FIX N1 (KC9-2): the director-facing fact names no step; the AD-only instruction rides in `hint`
        const c = checkGrounded(bad, [tool], app);
        expect(`${c?.fact} ${c?.hint}`).toBe("this message's read says 4 cards: Large Glorious Symphony Hall, CONDUCTOR, ORCHESTRA, CONDUCTOR'S WAND. (bibleStatus) Say exactly that list.");
        expect(checkGrounded(bad.replace('Five', 'Four'), [tool], app)?.sentence).toMatch(/Voice Over/);
        expect(checkGrounded("Four cards still need a picture:\n\n1. **Large Glorious Symphony Hall**\n2. **CONDUCTOR**\n3. **ORCHESTRA**\n4. **CONDUCTOR'S WAND**", [tool], app)).toBeUndefined();
    });
});

describe('KR4-8 — counts and unasked paid steps', () => {
    it('"Four pictures are made" with no tool count is held; a count the tool says passes', () => {
        const r: ADReceipt[] = [{ tool: 'readProject', ok: true, message: 'Looked at "Klotho Rerun 4": has a screenplay, 1 scene(s), 5 Bible entries.' }];
        expect(checkGrounded('The Bible has five cards. Four pictures are made.', r, { ...app, tools: `[studio] readProject done: ${r[0].message}` })?.reason).toMatch(/Four pictures/);
        const takes: ADReceipt[] = [{ tool: 'makeLineRead', ok: true, message: 'Read made. Checked: 2 takes of the line are saved and selected.' }];
        expect(checkGrounded('Two takes are made in Brian\'s voice.', takes, app)).toBeUndefined();
    });
    it('unaskedSpend: a picture after "Pick take 2." is unasked; asked / a bare yes to the offer is not', () => {
        expect(unaskedSpend('makeBiblePicture', 'Pick take 2.')).toBe('a picture');
        expect(unaskedSpend('makeBiblePicture', 'Make the WAND picture.')).toBeNull();
        expect(unaskedSpend('makeLineRead', 'Read line 24 twice.')).toBeNull();
        expect(unaskedSpend('pickLineRead', 'Pick take 2.')).toBeNull();
        const t: ADLoopTurn[] = [{ role: 'user', content: 'Make two takes of line 23.' }, { role: 'assistant', content: 'Done. Shall I make the WAND picture now?' }, { role: 'user', content: 'Yes.' }];
        expect(unaskedSpend('makeBiblePicture', askedWords(t))).toBeNull();
        t[2].content = 'Pick take 2.';
        expect(unaskedSpend('makeBiblePicture', askedWords(t))).toBe('a picture');
    });
    it('in the loop: "Pick take 2." → the take is picked, the WAND picture is NOT started, offered in words', async () => {
        const r = await run('Pick take 2.', [
            action('pickLineRead', { line: '23', take: '2', scene: '1' }),
            "Take 2 is picked. Now the CONDUCTOR'S WAND picture.\n" + action('makeBiblePicture', { card: "CONDUCTOR'S WAND" }),
            "Take 2 is picked. Want me to make the CONDUCTOR'S WAND picture next?",
        ]);
        expect(ran).toEqual(['pickLineRead']);
        expect(approvals).toEqual([]);
        expect(r.notes.some((n) => n.startsWith('[studio:spend]'))).toBe(true);
        expect(r.shown.join('\n')).toContain('Want me to make');
    });
    it('asked in this message → the paid step goes to its card', async () => {
        const r = await run("Make the CONDUCTOR'S WAND picture.", [action('makeBiblePicture', { card: "CONDUCTOR'S WAND" })]);
        expect(r.stop).toBe('needs-approval');
        expect(approvals).toEqual(['makeBiblePicture']);
    });
});

describe('KR-7 / KR3-14 — never an empty turn (the record\'s sequences)', () => {
    const H5_REPLY = 'A picture of the Conductor — the maestro of this symphony, keeping the orchestra in time. ' +
        'What does the Conductor believe about himself that isn\'t true? What is he hiding from?';
    it('H5 try 1: story questions held, the job re-asked once → the picture card', async () => {
        const r = await run('Make the Story Bible picture for the CONDUCTOR.', [H5_REPLY, action('makeBiblePicture', { card: 'CONDUCTOR' })]);
        expect(r.asks).toBe(2);
        expect(r.notes.some((n) => n.startsWith('[studio:job]'))).toBe(true);
        expect(approvals).toEqual(['makeBiblePicture']);
    });
    it('H5 try 1, the re-ask also gives nothing → the plain line, never empty', async () => {
        const r = await run('Make the Story Bible picture for the CONDUCTOR.', [H5_REPLY, '']);
        expect(r.shown.at(-1)).toBe(DIDNT_GET_IT_LINE);
    });
    it('the brain sends nothing at all → asked again, then the plain line', async () => {
        const r = await run('Make the Story Bible picture for the CONDUCTOR.', ['', '']);
        expect(r.asks).toBe(2);
        expect(r.notes.some((n) => n.startsWith('[studio:empty]'))).toBe(true);
        expect(r.shown).toEqual([DIDNT_GET_IT_LINE]);
    });
    it('"best engine": the list was read, the reply named the engine and stopped → re-asked → the pay card', async () => {
        const r = await run("Now shot 1B's video from its first frame, 5 seconds, on the best engine you have.", [
            action('listVideoEngines', { seconds: 5 }),
            "Kling 4.0 is the best engine — proven, 5-second lengths, your key ready.  Shot 1B's video from its first frame, 5 seconds, Kling 4.0.",
            action('makeSegment', { shot: '1B', job: 'image-to-video', duration: 5, model: 'Kling 4.0' }),
        ]);
        expect(r.notes.some((n) => n.startsWith('[studio:job]'))).toBe(true);
        expect(approvals).toEqual(['makeSegment']);
    });
    it('a question back to the director is an answer (not re-asked)', async () => {
        const r = await run('Make the Story Bible picture for the CONDUCTOR.', ['Which look — formal tails or rehearsal clothes?']);
        expect(r.asks).toBe(1);
        expect(r.shown).toEqual(['Which look — formal tails or rehearsal clothes?']);
    });
});
