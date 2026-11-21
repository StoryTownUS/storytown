// Owner 2026-11-03: the AD's message is built cache-friendly (fixed parts first, page context last)
// and only the recent part of the project's chat is sent (older turns = one plain note).
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { withContextOnLatest, recentWindow, droppedNote, RECENT_TURNS, TRIM_STEP } from '../lib/assistant-director/ad-send-order';

type T = { role: 'user' | 'assistant'; content: string; hidden?: boolean };
const chat = (n: number): T[] => Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: `m${i}` }));

describe('AD send order — cache-friendly', () => {
    it('system prompt has NO page context (it changes every move and would break the cache)', () => {
        const src = fs.readFileSync(path.join(__dirname, '../app/api/chat/open-thought/route.ts'), 'utf8');
        const line = src.split('\n').find((l) => l.includes('const fullSystemPrompt ='))!;
        expect(line).not.toContain('contextBlock');
        expect(src).toContain('withContextOnLatest(endOnUser(messages), contextBlock)'); // H-RT-17: never an assistant prefill
    });
    it('page context rides on the latest message only; older messages byte-identical', () => {
        const msgs = chat(5);
        const out = withContextOnLatest(msgs, '\nUser is on Storyboard');
        expect(out.slice(0, 4)).toEqual(msgs.slice(0, 4));
        expect(out[4].content).toContain('m4');
        expect(out[4].content).toContain('[Where the director is right now]');
        expect(msgs[4].content).toBe('m4'); // saved chat untouched
    });
});

describe('AD recent window', () => {
    it('short chats are sent whole', () => {
        const r = recentWindow(chat(RECENT_TURNS + TRIM_STEP));
        expect(r.dropped).toBe(0);
    });
    it('long chats keep at least the last RECENT_TURNS and start on a director message', () => {
        const turns = chat(1344);
        const r = recentWindow(turns);
        expect(r.kept.length).toBeGreaterThanOrEqual(RECENT_TURNS);
        expect(r.kept.length).toBeLessThan(RECENT_TURNS + TRIM_STEP + 2);
        expect(r.kept[0].role).toBe('user');
        expect(r.kept[r.kept.length - 1]).toBe(turns[turns.length - 1]);
    });
    it('cut moves in steps: the next few messages keep the SAME start (cache-stable)', () => {
        const a = recentWindow(chat(200));
        const b = recentWindow(chat(202));
        const c = recentWindow(chat(204));
        expect(b.dropped).toBe(a.dropped);
        expect(c.dropped).toBe(a.dropped);
    });
    it('never starts on a hidden studio note (keeps a tool exchange whole)', () => {
        const turns = chat(200);
        const r0 = recentWindow(turns);
        turns[r0.dropped] = { ...turns[r0.dropped], hidden: true };
        const r = recentWindow(turns);
        expect(r.kept[0].hidden).not.toBe(true);
        expect(r.kept[0].role).toBe('user');
    });
    it('the dropped note says so plainly and points to the tools', () => {
        const n = droppedNote(1200);
        expect(n).toContain('1200 older messages are not resent');
        expect(n).toMatch(/read it with your tools/);
    });
});
