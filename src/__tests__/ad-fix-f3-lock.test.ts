/* @vitest-environment jsdom */
/* LOCK — AD-FIX F3 (Klotho diagnostic run 2026-11-17; LOCKS.md rows 2026-11-17): the Bell and the AD's honesty.
   1. H10/KF-17 the Bell is per project: lines carry the project id; another project's lines are never shown or
      handed to the AD; old unlabeled lines sit under "Earlier (other projects)" and never reach the AD.
   2. KR-3 a Bell line naming a fixable state is marked resolved once the state is fixed, and never handed to the AD.
   3. KR-4 the director's CURRENT ask outranks the Bell: the rule text + Bell lines as background + "clear them first" held.
   4. KR-9 an unknown setting is refused with the real list, never dropped.
   5. H6/KF-15/KF-1/KF-8 imitated results held; other call formats run or are told back; "set/now" claims with no tool held.
   6. KR-7 the persona's story question never stands in front of a direct job.
   7. KR-1 an authorship cause from another project never fails the write; a failed write is amber. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach } from 'vitest';
import {
    useErrorLogStore, bell, bellFor, bellForAD, setBellProjectSource, APP_WIDE, type ErrorLogEntry,
} from '@/stores/error-log-store';
import { fixedNow, type BellLive } from '@/lib/bell-recheck';
import { happeningNowLines, HAPPENING_RULE } from '@/lib/assistant-director/ad-state-report';
import { checkReply, fakeResultsIn, stripFakeResults, detoursForBell, sendBackNote } from '@/lib/assistant-director/ad-honesty';
import { checkArgNames } from '@/lib/assistant-director/ad-executor';
import { readADAction } from '@/lib/assistant-director/ad-protocol';
import { gateStoryQuestions, isStoryQuestion, isDirectJob, __resetManners } from '@/lib/assistant-director/ad-manners';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { setLastAsk, lastAskSeq } from '@/lib/authorship/app/actor';

let open = 'p1';
beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => open);
});

describe('1 · H10/KF-17 the Bell is per project', () => {
    it('switch projects → no lines from the other, in the Bell or for the AD', () => {
        open = 'p1'; bell('Shot 1 failed', 'error'); bell('Pick a voice for Voice Over.', 'warning');
        open = 'p2'; bell('Saved', 'success');
        const all = useErrorLogStore.getState().entries;
        expect(all.map((e) => e.projectId)).toEqual(['p2', 'p1', 'p1']);
        expect(bellFor(all, 'p2').mine.map((e) => e.message)).toEqual(['Saved']);
        expect(bellForAD(all, 'p2').map((e) => e.message)).toEqual(['Saved']);
        expect(bellForAD(all, 'p1').map((e) => e.message)).toEqual(['Pick a voice for Voice Over.', 'Shot 1 failed']);
        const block = happeningNowLines(bellForAD(all, 'p2'), 0, []).join('\n');
        expect(block).not.toContain('Shot 1 failed');
        expect(block).not.toContain('Pick a voice');
    });
    it('the same words in another project are a new line, not a fold into the other project\'s', () => {
        open = 'p1'; bell('Upload failed', 'error');
        open = 'p2'; bell('Upload failed', 'error');
        expect(useErrorLogStore.getState().entries).toHaveLength(2);
    });
    it('no project open → app-wide (shown in every project); old lines with no id → "Earlier", never to the AD', () => {
        open = ''; bell('Cloud GPU idle', 'warning');
        const legacy: ErrorLogEntry = { id: 'old', timestamp: 1, message: 'Shots 1H, 1I can\'t find their words in the script.', read: false };
        const all = [...useErrorLogStore.getState().entries, legacy];
        expect(all[0].projectId).toBe(APP_WIDE);
        expect(bellFor(all, 'p9').mine.map((e) => e.id)).toEqual([all[0].id]);
        expect(bellFor(all, 'p9').earlier.map((e) => e.id)).toEqual(['old']);
        expect(bellForAD(all, 'p9').map((e) => e.id)).not.toContain('old');
    });
    it('the Bell panel and the AD readers use the per-project lists', () => {
        const panel = readFileSync('src/components/ErrorLogPanel.tsx', 'utf8');
        expect(panel).toContain('bellFor(all, pid)');
        expect(panel).toContain('Earlier (other projects)');
        expect(readFileSync('src/lib/assistant-director/ad-state-report.ts', 'utf8')).toContain('bellForAD(useErrorLogStore.getState().entries)');
        expect(readFileSync('src/lib/assistant-director/ad-loop.ts', 'utf8')).toMatch(/unreadReds: bellForAD\(/);
        expect(readFileSync('src/stores/project-store.ts', 'utf8')).toContain('setBellProjectSource(');
    });
});

describe('2 · KR-3 fixed lines clear', () => {
    const live = (p: Partial<BellLive> = {}): BellLive => ({
        entry: (n) => (n === 'Voice Over' ? { voice: true, picture: false } : n === 'CONDUCTOR' ? { voice: false, picture: true } : undefined),
        unlinkedSince: () => 0, offlineSince: () => null, ...p,
    });
    const e = (message: string) => ({ message, timestamp: 10 });
    it('"Pick a voice for X" is fixed once X has a voice', () => {
        expect(fixedNow(e('Pick a voice for Voice Over.'), live())).toBe(true);
        expect(fixedNow(e('Pick a voice for CONDUCTOR.'), live())).toBe(false);
    });
    it('"X has no Bible picture" is fixed once every named entry has one', () => {
        expect(fixedNow(e('CONDUCTOR has no Bible picture yet.'), live())).toBe(true);
        expect(fixedNow(e('CONDUCTOR, ORCHESTRA have no Bible picture yet.'), live())).toBe(false);
    });
    it('lost words / offline clips: fixed only by a check NEWER than the line that finds none', () => {
        expect(fixedNow(e("Shots 1H, 1I can't find their words in the script."), live())).toBe(true);
        expect(fixedNow(e("Shot 1H can't find its words in the script."), live({ unlinkedSince: () => null }))).toBe(false);
        expect(fixedNow(e('3 files are offline — these clips won\'t play until you relink them.'), live())).toBe(false);
        expect(fixedNow(e('3 files are offline — these clips won\'t play until you relink them.'), live({ offlineSince: () => 0 }))).toBe(true);
    });
    it('a resolved line is never handed to the AD', () => {
        bell('Pick a voice for Voice Over.', 'warning');
        const id = useErrorLogStore.getState().entries[0].id;
        useErrorLogStore.getState().markResolved([id]);
        expect(bellForAD(useErrorLogStore.getState().entries)).toEqual([]);
        expect(happeningNowLines(useErrorLogStore.getState().entries, 0, []).join('\n')).not.toContain('Pick a voice');
    });
});

describe('3 · KR-4/H2 the director outranks the Bell', () => {
    it('the rule: the current ask first, Bell lines are background — never "outranks the chat"', () => {
        expect(HAPPENING_RULE).toContain("The director's CURRENT ask comes first");
        expect(HAPPENING_RULE).toMatch(/Bell lines are BACKGROUND, not urgent unless the director asks/);
        expect(HAPPENING_RULE).toMatch(/never pause an asked job/);
        expect(HAPPENING_RULE).not.toMatch(/outranks/);
        bell('Authorship record: a decision couldn\'t be written', 'error');
        expect(happeningNowLines(useErrorLogStore.getState().entries, 0, [])[0]).toContain(HAPPENING_RULE);
    });
    it('"clear the errors first" is held while the director asked for something else', () => {
        const facts = { gpuRented: false, unreadReds: ['Shot 1 failed'], bellLines: ['Shot 1 failed'] };
        for (const s of ['Three errors are in the way. Let me clear them first.', 'Once that clears, we\'ll pick the voice.', 'The project is blocked until the Authorship record is fixed.']) {
            expect(detoursForBell(s), s).toBe(true);
            expect(checkReply(s, [], undefined, facts)).toMatchObject({ ok: false, kind: 'bell-detour' });
        }
        expect(checkReply('Let me clear them first.', [], undefined, { ...facts, askedAboutBell: true }).ok === false
            && (checkReply('Let me clear them first.', [], undefined, { ...facts, askedAboutBell: true }) as { kind: string }).kind === 'bell-detour').toBe(false);
        const v = checkReply('Let me clear the errors first.', [], undefined, facts);
        expect(!v.ok && sendBackNote(v)).toMatch(/current ask comes first/);
    });
});

describe('4 · KR-9 unknown settings are refused, never dropped', () => {
    const tool = { key: 'makeShotPicture', params: [{ id: 'shotId' }, { id: 'shot' }, { id: 'anyway' }, { id: 'resolution' }] as never };
    it('names the setting, the closest real one and the full list; nothing ran', () => {
        const r = checkArgNames(tool, { shot: '1A', size: 'small' });
        expect(r).toHaveProperty('refused');
        const msg = (r as { refused: string }).refused;
        expect(msg).toContain('makeShotPicture has no setting "size" — did you mean "resolution"?');
        expect(msg).toContain('Its settings are: shotId, shot, anyway, resolution.');
        expect(msg).toMatch(/Nothing ran and nothing was set/);
        expect((checkArgNames(tool, { shot: '1A', goAhead: true }) as { refused: string }).refused).toContain('did you mean "anyway"');
    });
    it('real params pass; an alias only through the tool\'s own map, said back', () => {
        expect(checkArgNames(tool, { shot: '1A', anyway: true, x: undefined })).toEqual({ args: { shot: '1A', anyway: true, x: undefined }, used: [] });
        const r = checkArgNames({ ...tool, argAliases: { goAhead: 'anyway' } }, { shot: '1A', goAhead: true });
        expect(r).toEqual({ args: { shot: '1A', anyway: true }, used: ['(setting "goAhead" read as "anyway")'] });
    });
    it('the executor checks every fresh call before anything runs', () => {
        const src = readFileSync('src/lib/assistant-director/ad-executor.ts', 'utf8');
        expect(src).toMatch(/if \(opts\.fromModel && !opts\.approved\) \{\s*const named = checkArgNames\(tool, call\.args \?\? \{\}\);/);
        expect(readFileSync('src/lib/assistant-director/ad-loop.ts', 'utf8')).toContain('executeADTool(parsed.call, { ...opts, fromModel: true })');
    });
});

describe('5 · H6/KF-15 fake results, other call formats, KF-1/KF-8 claims with no tool', () => {
    it('an imitated "[studio]" result with no tool step is held; a real one backed by its receipt is not', () => {
        const fake = 'Done.\n\n**[studio] Timeline "Timeline" is open, 45 shots.**';
        expect(fakeResultsIn(fake, [])).toHaveLength(1);
        expect(checkReply(fake, [])).toMatchObject({ ok: false, kind: 'fake-result' });
        expect(checkReply('Checked: all 45 shots have words.', [])).toMatchObject({ ok: false, kind: 'fake-result' });
        expect(fakeResultsIn('[studio] readTimeline done: 45 shots', [{ tool: 'readTimeline', ok: true, message: '45 shots' }])).toEqual([]);
    });
    it('words WITH an action lose their imitated result (the call has not run yet)', () => {
        const r = stripFakeResults("I'll set the turn first.  [studio] setSceneTurn done: Scene 1 turn set to line 29.");
        expect(r.text).toBe("I'll set the turn first.");
        expect(r.cut[0]).toContain('setSceneTurn done');
    });
    it('<function_calls> with ONE real call runs as that call; anything else is told back as not run', () => {
        const one = readADAction('Showing the card. <function_calls> [{"tool": "readProject", "args": {}}] </function_calls>');
        expect(one).toMatchObject({ kind: 'action', call: { tool: 'readProject', args: {} }, cleanText: 'Showing the card.' });
        const unknown = readADAction('<function_calls> [{"tool": "readScene2", "args": {}}] </function_calls>');
        expect(unknown).toMatchObject({ kind: 'garbled' });
        expect((unknown as { reason: string }).reason).toMatch(/NOT run/);
        expect(readADAction('<function_calls> [{"tool":"readProject","args":{}},{"tool":"readProject","args":{}}]</function_calls>')).toMatchObject({ kind: 'garbled' });
        expect(readADAction('Here: {"tool": "nopeTool", "args": {}}')).toEqual({ kind: 'prose' }); // R1b: an example stays talk
        expect(readADAction('Here: {"tool": "readProject", "args": [1]}')).toMatchObject({ kind: 'garbled' });
        expect(readADAction('Here: {"tool": "readProject", "args": {}}')).toMatchObject({ kind: 'action' });
        expect(readADAction('The data is ```json\n{"a": 1}\n```')).toEqual({ kind: 'prose' });
    });
    it('KF-1 / KF-8: "Approval is set to Manual", "voice is set to Brian" with ZERO tool steps → held', () => {
        expect(checkReply('Approval is set to Manual. From now on, every spend shows you a card first.', [])).toMatchObject({ ok: false, kind: 'no-work-claim' });
        expect(checkReply("Voice Over's voice is set to Brian.", [])).toMatchObject({ ok: false, kind: 'no-work-claim' });
        expect(checkReply("Voice Over's voice is set to Brian.", [{ tool: 'pickCharacterVoice', ok: true, message: 'Voice Over now speaks with Brian.' }]).ok).toBe(true);
    });
});

describe('6 · KR-7 the persona question never stands in front of a direct job', () => {
    beforeEach(() => __resetManners());
    it('"lying to themselves" is a story question', () => {
        expect(isStoryQuestion('What is the conductor lying to themselves about?')).toBe(true);
        expect(isStoryQuestion('What does he believe that isn\'t true?')).toBe(true);
    });
    it('a direct job ("make the picture", "send", "read") holds the question until the job did something', () => {
        expect(isDirectJob("Make shot 1A's storyboard picture.")).toBe(true);
        expect(isDirectJob('Now send it to the timeline.')).toBe(true);
        expect(isDirectJob('What do you think of the conductor?')).toBe(false);
        const q = 'Before the camera: what is the conductor lying to themselves about?';
        const held = gateStoryQuestions(q, { projectId: 'p', directorWords: "Make shot 1A's storyboard picture.", beforeJob: false, didWork: false });
        expect(held.dropped).toHaveLength(1);
        expect(held.dropped[0].why).toMatch(/asked for a job/);
        const after = gateStoryQuestions(q, { projectId: 'p', directorWords: "Make shot 1A's storyboard picture.", beforeJob: false, didWork: true });
        expect(after.dropped).toHaveLength(0);
        expect(gateStoryQuestions(q, { projectId: 'p2', directorWords: 'Tell me about the conductor.', beforeJob: false, didWork: false }).dropped).toHaveLength(0);
    });
});

describe('7 · KR-1 authorship: a cause from another project never fails the write; a failed write is amber', () => {
    beforeEach(() => {
        _closeAllForTests();
        (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    });
    it('the import path: script_saved into a NEW project with the old project\'s ask seq as cause → written, no Bell', async () => {
        const bells: { kind: string; message: string }[] = [];
        const k = new RecordKeeper({ userId: 'u', now: () => new Date(Date.UTC(2026, 10, 17)), subtle: webcrypto.subtle as unknown as SubtleCrypto, bell: (kind, message) => { bells.push({ kind, message }); } });
        const r = await k.record('new-project', { type: 'write.script_saved', w: 'big', cause: 57 });
        expect(r).toEqual({ chain: expect.any(String), seq: 2 });
        expect(bells).toEqual([]);
    });
    it('the last ask is a cause only in its own project', () => {
        setLastAsk(57, 'old-project');
        expect(lastAskSeq('old-project')).toBe(57);
        expect(lastAskSeq('new-project')).toBeNull();
        setLastAsk(null);
    });
    it('a failed authorship write is amber background info', () => {
        expect(readFileSync('src/lib/authorship/app/keeper.ts', 'utf8')).toContain(`this.bell('warning', "Authorship record: a decision couldn't be written"`);
    });
});
