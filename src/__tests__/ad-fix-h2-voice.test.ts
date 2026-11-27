// @vitest-environment jsdom
/* LOCK — AD-FIX H2 KR4-2 (Klotho rerun 4, 2026-11-17): a voice for a Bible card from ANY page. From /develop:
   "Give Voice Over a calm warm male voice." → an offer from the house list (a false "not a voice" is held) → "Brian." →
   the card's voice is set by pickCharacterVoice, no refusal, no department to open. Real executor, no paid call. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, type BibleEntity } from '@/lib/schema';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { toolsFor, describeADToolsFor, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { buildStateReport } from '@/lib/assistant-director/ad-state-report';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

const ent = (id: string, type: BibleEntity['type'], name: string): BibleEntity =>
    ({ id, type, name, description: 'x y', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 } as BibleEntity);
const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'proj-h2v');
    const p = createProject('Klotho Rerun 4');
    p.id = 'proj-h2v';
    p.scenes = [createScene('INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT', 0)];
    p.bibleEntities = [ent('auto-voice-over', 'character', 'Voice Over'), ent('auto-conductor', 'character', 'CONDUCTOR')];
    useProjectStore.setState({ project: p } as never);
});

describe('KR4-2 — the voice tools and the house list reach the AD on every page', () => {
    it('pickCharacterVoice + previewVoice are shown on every page (everyPage, no other non-reading tool is)', () => {
        for (const page of ['welcome', 'develop', 'bible', 'coverage', 'storyboard', 'timeline', 'training']) {
            const keys = toolsFor(page).map((t) => t.key);
            expect(keys, page).toEqual(expect.arrayContaining(['pickCharacterVoice', 'previewVoice']));
        }
        expect(AD_TOOLS.filter((t) => t.everyPage).map((t) => t.key).sort()).toEqual(['pickCharacterVoice', 'previewVoice']);
        expect(describeADToolsFor('develop')).toMatch(/pickCharacterVoice\([\s\S]*Brian/);
    });
    it("the AD's context lists the house voices (from the app's list) and says engines are not voices", () => {
        const r = buildStateReport({ projectName: 'K', path: '/develop', timeline: null, openShotId: null, selectedShotIds: [], scenes: 1, storyboardShots: 0, storyboardShotsWithPicture: 0, askedAboutShot: null });
        expect(r).toMatch(/Voices \(pickCharacterVoice, free, any page\): Rachel calm woman, .*Brian deep man/);
        expect(r).toMatch(/Engines \(Eleven v3, Eleven v4, GPT-4o mini TTS\) are NOT voices/);
        expect(r).not.toMatch(/TTS-1/);
        expect(r).toMatch(/Script words \/ line numbers: ONLY from readTechScript \/ readScene/);
    });
});

describe('KR4-2 — from /develop: a calm warm male voice → Brian → set', () => {
    it('the false "not a voice" is held; the offer comes from the list; "Brian." sets the card', async () => {
        const turns: ADLoopTurn[] = [];
        const say = async (director: string, replies: string[]) => {
            turns.push({ role: 'user', content: director });
            __resetADJobs();
            let i = 0;
            beginADMove();
            await runADLoop({
                askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); },
                onApproval: () => { throw new Error('no card expected'); }, getTurns: () => turns, currentPage: () => 'develop',
            });
            endADMove();
        };
        await say('Give Voice Over a calm warm male voice.', [
            "Brian is not a voice in the app's list. The voices available are Eleven Labs v3 voice and OpenAI TTS-1.",
            'For a calm, warm male voice: George (warm man) or Brian (deep man). Which one?',
        ]);
        await say('Brian.', [action('pickCharacterVoice', { card: 'Voice Over', voice: 'Brian' }), "Brian is now Voice Over's voice."]);
        const shown = turns.filter((t) => t.role === 'assistant' && !t.hidden && !t.step).map((t) => t.content).join('\n');
        expect(shown).not.toMatch(/not a voice|TTS-1/);
        expect(shown).toContain('George (warm man) or Brian (deep man)');
        expect(turns.some((t) => t.hidden && /^\[honesty-check\][\s\S]*Brian \(American · deep man\)/.test(t.content))).toBe(true);
        const note = turns.find((t) => t.hidden && t.content.startsWith('[studio] pickCharacterVoice'))!.content;
        expect(note).toMatch(/^\[studio\] pickCharacterVoice done: Brian is now the voice on Voice Over's card/);
        expect(note).not.toMatch(/opened the Story Bible/);
        expect(useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'auto-voice-over')!.voice?.id).toBe('Brian');
    });
});
