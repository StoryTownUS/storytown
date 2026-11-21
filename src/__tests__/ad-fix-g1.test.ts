// @vitest-environment jsdom
/* LOCK — AD-FIX G1 (Klotho rerun 3, 2026-11-17): the AD finds everything by the NAME the director uses. Identity by id
   inside, names in words. No paid calls anywhere in this file (the line-read maker is a stand-in). */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const reads = vi.hoisted(() => ({ n: 0, vault: new Map<string, Blob>() }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<typeof import('@/lib/media-store')>()), getMedia: async (k: string) => reads.vault.get(k) ?? null }));
vi.mock('@/lib/line-reads-run', async (orig) => {
    const real = await orig<typeof import('@/lib/line-reads-run')>();
    return {
        ...real,
        // stand-in for the paid read: saves a take on the line exactly like saveRead (no speech call)
        makeLineRead: async (techLineId: string) => {
            const { useProjectStore } = await import('@/stores/project-store');
            const { lineReadPlan } = await import('@/lib/line-reads');
            const p = useProjectStore.getState().project!;
            const plan = lineReadPlan(p, techLineId);
            if (!plan.ok) throw new Error(plan.stop);
            const id = `take-${++reads.n}`;
            const read = { id, techLineId, sceneId: plan.scene.id, speakerId: plan.speakerId, voiceId: plan.voiceId, words: plan.words, lineText: plan.line.text, mediaKey: `k:${id}`, engine: 'Eleven v3 voice · fal', createdAt: reads.n };
            useProjectStore.setState({ project: { ...p, lineReads: [...(p.lineReads ?? []), read], lineReadPick: p.lineReadPick?.[techLineId] ? p.lineReadPick : { ...(p.lineReadPick ?? {}), [techLineId]: id } } } as never);
            return read;
        },
    };
});
vi.mock('@/lib/providerStore', async (orig) => ({
    ...(await orig<typeof import('@/lib/providerStore')>()),
    getProviderConfig: () => ({ falKey: 'fal-x' }),   // a key in the bag so the price/ask card is reached — nothing is ever sent
}));
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));

import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { createProject, createScene, type BibleEntity, type Project, type TechLine } from '@/lib/schema';
import { findBibleCard } from '@/lib/entity-name-key';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { asCalled } from '@/lib/assistant-director/ad-types';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { readBibleEntry } from '@/lib/bible-actions';

const tool = (k: string) => getADTool(k)!;
const proj = () => useProjectStore.getState().project!;
const ent = (id: string, type: BibleEntity['type'], name: string): BibleEntity =>
    ({ id, type, name, description: 'x y', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 } as BibleEntity);
const tl = (id: string, kind: TechLine['kind'], text: string, speaker?: string, presence: TechLine['presence'] = {}): TechLine =>
    ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence });
const IDS = /auto-|tl-\d|sc1|take-\d/;

function seed(): Project {
    const p = createProject('G1');
    p.id = 'proj-g1';
    const sc = createScene('INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [
        tl('tl-1', 'action', 'The conductor raises the baton.', undefined, { 'auto-conductor': 'present' }),
        tl('tl-d', 'divider', 'ON SCREEN: KLOTHO'),
        tl('tl-2', 'dialogue', 'This is KLOTHO', 'auto-voice-over', { 'auto-conductor': 'present', 'auto-voice-over': 'voice' }),
        tl('tl-3', 'action', 'Circle around the orchestra.', undefined, { 'auto-conductor': 'present' }),
        tl('tl-4', 'dialogue', 'Your body is the music.', 'auto-voice-over', { 'auto-conductor': 'present', 'auto-voice-over': 'voice' }),
    ];
    p.scenes = [sc];
    const vo = { ...ent('auto-voice-over', 'character', 'Voice Over'), voice: { id: 'Brian' } } as BibleEntity;
    p.bibleEntities = [vo, ent('auto-conductor', 'character', 'CONDUCTOR'), ent('auto-orchestra', 'character', 'ORCHESTRA'),
        ent('auto-large-glorious-symphony-hall', 'location', 'Large Glorious Symphony Hall'), ent('auto-wand', 'object', 'WAND')];
    p.lineReads = []; p.lineReadPick = {};
    useProjectStore.setState({ project: p } as never);
    return p;
}
const say = (director: string) => useADConversationStore.setState({ turns: [{ role: 'user', content: director }], jobProjectId: null } as never);

beforeEach(() => { seed(); reads.n = 0; useADConversationStore.setState({ turns: [], jobProjectId: null } as never); });

describe('1 · findBibleCard — one finder: id, any spelling, "the conductor", "CONDUCTOR\'s card", "card auto-x"', () => {
    const all = () => proj().bibleEntities;
    const name = (ref: string) => { const r = findBibleCard(all(), ref); return 'entry' in r ? r.entry.name : r.refusal; };
    it('finds the card from the words a director uses', () => {
        expect(name('auto-orchestra')).toBe('ORCHESTRA');
        expect(name('Orchestra')).toBe('ORCHESTRA');
        expect(name('the conductor')).toBe('CONDUCTOR');
        expect(name("CONDUCTOR's card")).toBe('CONDUCTOR');
        expect(name('Voice Over’s card')).toBe('Voice Over');
        expect(name('card auto-voice-over')).toBe('Voice Over');
        expect(name('the hall')).toBe('Large Glorious Symphony Hall');
        expect(name('the wand')).toBe('WAND');
    });
    it('unknown / ambiguous → a plain refusal naming the cards, never ids, never "readProject"', () => {
        const none = name('Klotho');
        expect(none).toMatch(/no Story Bible card "Klotho"/);
        expect(none).toContain('CONDUCTOR (character)');
        expect(none).not.toMatch(/auto-|readProject/);
        const two = findBibleCard([...all(), ent('x-hall', 'location', 'Small Hall')], 'hall');
        expect('refusal' in two && two.refusal).toMatch(/could be Large Glorious Symphony Hall \(place\) or Small Hall \(place\)/);
    });
    it('makeBiblePicture by NAME: the ask card names the card; an unknown name is refused BEFORE any card, names listed', async () => {
        const out = await executeADTool({ tool: 'makeBiblePicture', args: { card: 'the orchestra' } }, { fromModel: true });
        expect(out.status, JSON.stringify(out)).toBe('needs-approval');
        if (out.status === 'needs-approval') expect(out.prompt).toMatch(/ORCHESTRA/);
        const bad = await executeADTool({ tool: 'makeBiblePicture', args: { card: 'Orchestra pit' } }, { fromModel: true });
        expect(bad.status).toBe('error');
        if (bad.status === 'error') { expect(bad.result.message).toContain('ORCHESTRA (character)'); expect(bad.result.message).not.toMatch(/auto-|readProject/); }
        // the brain's KR3-3 call: `entry` (read as card) and the old cardId still work
        const entry = await executeADTool({ tool: 'makeBiblePicture', args: { entry: 'CONDUCTOR' } }, { fromModel: true });
        expect(entry.status).toBe('needs-approval');
        const old = await executeADTool({ tool: 'makeBiblePicture', args: { cardId: 'auto-conductor' } }, { fromModel: true });
        expect(old.status).toBe('needs-approval');
    });
    it('readBibleEntry + bibleStatus entry / card take the name as said', async () => {
        expect(readBibleEntry('the conductor')).toMatch(/^CONDUCTOR \(character\) now reads/);
        const r = await executeADTool({ tool: 'bibleStatus', args: { card: "Voice Over's card" } }, { fromModel: true });
        expect(r.status === 'done' && r.result.message).toMatch(/^Voice Over \(character\) now reads/);
    });
});

describe('2 · KR3-4 — a person named "Voice Over" gets the CARD voice, never a spoken clip', () => {
    it('pickCharacterVoice by name / "X\'s card" / "card auto-x" sets the card voice (free, no card)', async () => {
        for (const card of ['Voice Over', "Voice Over's card", 'card auto-voice-over']) {
            const out = await executeADTool({ tool: 'pickCharacterVoice', args: { card, voice: 'Daniel' } }, { fromModel: true });
            expect(out.status, card).toBe('done');
            expect(proj().bibleEntities.find((e) => e.id === 'auto-voice-over')!.voice!.id).toBe('Daniel');
            if (out.status === 'done') expect(out.result.message).toMatch(/^Daniel is now the voice on Voice Over's card\./);
        }
        const no = await executeADTool({ tool: 'pickCharacterVoice', args: { card: 'the wand', voice: 'Brian' } }, { fromModel: true });
        expect(no.status).toBe('error'); // a prop is no person
    });
    it('"Brian." as generateVoice words → refused before any pay card, pointing at pickCharacterVoice', async () => {
        for (const text of ['Brian', 'Brian.', 'Voice Over']) {
            const out = await executeADTool({ tool: 'generateVoice', args: { text } }, { fromModel: true });
            expect(out.status, text).toBe('error');
            if (out.status === 'error') expect(out.result.message).toMatch(/not words to speak — nothing was made.*pickCharacterVoice/);
        }
    });
    it('the descriptions say it: generateVoice = loose clip of given words; pickCharacterVoice = every named person\'s voice', () => {
        const gv = tool('generateVoice').description;
        expect(gv).toMatch(/LOOSE spoken clip of words the director GIVES/);
        expect(gv).toMatch(/never sets someone's voice/);
        expect(gv).toMatch(/never a person's name or a voice name/);
        const pv = tool('pickCharacterVoice').description;
        expect(pv).toMatch(/"Voice Over" or "Narrator" is a PERSON, not the Muybridge Voice Over/);
        expect(pv).toMatch(/answers with just a voice name \("Brian\."\)/);
    });
    it('scripted brain: offered voices → "Brian." → the speak call is refused, the card voice is set', async () => {
        const { runADLoop } = await import('@/lib/assistant-director/ad-loop');
        const { beginADMove, endADMove } = await import('@/lib/undo/ad-step-undo');
        const action = (t: string, args: object) => '```ad-action\n' + JSON.stringify({ tool: t, args }) + '\n```';
        const turns: Array<{ role: 'user' | 'assistant'; content: string; hidden?: boolean; step?: string }> = [
            { role: 'user', content: 'Give Voice Over a calm warm male voice.' },
            { role: 'assistant', content: 'For Voice Over: Brian (warm, deep), Daniel (calm, British) or George (warm, mature). Which one?' },
            { role: 'user', content: 'Brian.' },
        ];
        const replies = [action('generateVoice', { text: 'Brian' }), action('pickCharacterVoice', { card: 'Voice Over', voice: 'Brian' }), "Brian is now Voice Over's voice."];
        let i = 0;
        proj().bibleEntities.find((e) => e.id === 'auto-voice-over')!.voice = undefined;
        beginADMove();
        await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t as never); }, onApproval: () => {}, getTurns: () => turns as never });
        endADMove();
        expect(proj().bibleEntities.find((e) => e.id === 'auto-voice-over')!.voice?.id).toBe('Brian');
        expect(turns.some((t) => t.hidden && /not words to speak/.test(t.content))).toBe(true);
    });
});

describe('3 · KR3-5 — "line 24" = the technical-script number Coverage shows; takes = one card', () => {
    it('line "3" (action) → refused in words with the dialogue lines nearest it; line "2" reads This is KLOTHO', async () => {
        // tech numbering: tl-1 = 1, (divider unnumbered), tl-2 = 2, tl-3 = 3, tl-4 = 4
        const act = await tool('makeLineRead').run({ line: '3' });
        expect(act.ok).toBe(false);
        expect(act.message).toMatch(/^Line 3 of the technical script \(the numbering Coverage shows\) is an action line: "Circle around the orchestra\."/);
        expect(act.message).toMatch(/Voice Over's line "This is KLOTHO"/);
        expect(act.message).not.toMatch(IDS);
        const r = await tool('makeLineRead').run({ line: 'line 2' });
        expect(r.ok, r.message).toBe(true);
        expect(proj().lineReads!.map((x) => x.techLineId)).toEqual(['tl-2']);
    });
    it('`line` as the words works too', async () => {
        const r = await tool('makeLineRead').run({ line: 'Your body is the music.' });
        expect(r.ok, r.message).toBe(true);
        expect(proj().lineReads!.map((x) => x.techLineId)).toEqual(['tl-4']);
    });
    it('takes: 2 → ONE ask card ("2 new takes"), two takes on the line; read-back checks both', async () => {
        const out = await executeADTool({ tool: 'makeLineRead', args: { line: '2', takes: 2 } }, { fromModel: true });
        expect(out.status, JSON.stringify(out)).toBe('needs-approval');
        if (out.status === 'needs-approval') { expect(out.prompt).toMatch(/2 new takes/); expect(out.prompt).not.toMatch(/\$|tl-/); }
        const r = await tool('makeLineRead').run({ line: '2', takes: 2 });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/takes 1, 2 of the line/);
        expect(proj().lineReads!.length).toBe(2);
        expect(proj().lineReadPick!['tl-2']).toBe('take-1');
        const { confirmChange } = await import('@/lib/assistant-director/ad-change-check');
        reads.vault.set('k:take-1', new Blob(['take one audio']));
        expect((await confirmChange('makeLineRead', {}, r)).ok).toBe(false);   // take 2 is not in the vault → caught
        reads.vault.set('k:take-2', new Blob(['take two audio']));
        const rb = await confirmChange('makeLineRead', {}, r);
        expect(rb.ok, JSON.stringify(rb)).toBe(true);
        expect((await tool('makeLineRead').run({ line: '2', takes: 9 })).ok).toBe(false);
    });
    it('pickLineRead / listLineReads take the Coverage number', async () => {
        await tool('makeLineRead').run({ line: '2', takes: 2 });
        const p = await tool('pickLineRead').run({ take: '2', line: '2' });
        expect(p.ok, p.message).toBe(true);
        expect(proj().lineReadPick!['tl-2']).toBe('take-2');
        const l = await tool('listLineReads').run({ line: 'line 2' });
        expect(l.message).toMatch(/take 1 \(Brian\), take 2 \(Brian\) ✓ selected/);
    });
    it('the descriptions: line = the Coverage number, never readScene\'s numbering', () => {
        expect(tool('makeLineRead').description).toMatch(/never readScene's screenplay numbering/);
        expect(tool('makeLineRead').params.map((x) => x.id)).toContain('takes');
    });
});

describe('4 · KR3-2 — "which cards still need a picture?" is the FREE list', () => {
    it('lookAtAll:true with no look / check / review words → free (no card), the reply says the look did not run', async () => {
        say('Which cards still need a picture?');
        expect(asCalled(tool('bibleStatus'), { lookAtAll: true }).classification).toBe('reversible');
        const out = await executeADTool({ tool: 'bibleStatus', args: { lookAtAll: true } }, { fromModel: true });
        expect(out.status).toBe('done');
        if (out.status === 'done') {
            expect(out.result.message).toMatch(/cards still need a picture: CONDUCTOR/);
            expect(out.result.message).toMatch(/paid look at all the pictures did NOT run/);
        }
    });
    it('"look at all the pictures together" → still the paid look card', async () => {
        say('Look at all the Bible pictures together — do they cut together?');
        expect(asCalled(tool('bibleStatus'), { lookAtAll: true }).classification).toBe('costly');
        const out = await executeADTool({ tool: 'bibleStatus', args: { lookAtAll: true } }, { fromModel: true });
        expect(out.status).toBe('needs-approval');
    });
    it('the description says when lookAtAll is right', () => {
        const d = tool('bibleStatus').params.find((x) => x.id === 'lookAtAll')!.description;
        expect(d).toMatch(/LOOK AT \/ CHECK \/ REVIEW \/ COMPARE ALL/);
        expect(tool('bibleStatus').description).toMatch(/"which cards still need a picture\?" = this, with NO lookAtAll/);
    });
});
