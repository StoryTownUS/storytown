/* AD-F9 · Hole #45 — the director never sees an internal id.
   Live: the AD wrote "rename ba-249f8301-195 to …" in the chat. A Bin item is named by its NAME
   (the label the Bin card shows); ids and MediaKeys are for tool calls only. Pinned here:
   the pure swap (`plainNames`), the loop's visible lines (a reply text pin: no "ba-…"), the
   house rule, and that the model's hidden copy keeps the raw words (the honesty check reads those). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async () => ({
        status: 'done',
        result: { ok: true, message: "4 assets in the Bin:\nDiner wide — still — shot-img:p:s1:t1 (1.00 MB) [id ba-249f8301-195]" },
    })),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));

import { plainNames, binItemName, __setBinNameReader, plainNamesNow } from '@/lib/assistant-director/ad-plain-names';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { AD_OPERATIONS } from '@/lib/assistant-director/ad-persona-operations';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';

const BIN = [
    { id: 'ba-249f8301-195', mediaKey: 'shot-img:p:s1:t1', label: 'Diner wide' },
    { id: 'ba-1730000000000-abc123', mediaKey: 'shot-video:p:s2:t1', label: 'Rooftop push-in' },
    { id: 'ba-0f0f0f0f-aaa', mediaKey: 'import:p:x', label: '  ' },
];

describe('plainNames — a Bin item is its name, never its id', () => {
    it('swaps a known id for the name the Bin shows (by id, not position)', () => {
        expect(plainNames('Shall I rename ba-249f8301-195 to "Diner night"?', BIN))
            .toBe('Shall I rename "Diner wide" to "Diner night"?');
        // Order of the Bin does not matter: identity by id.
        expect(plainNames('Rename ba-1730000000000-abc123?', [...BIN].reverse())).toBe('Rename "Rooftop push-in"?');
    });
    it('drops an id wrapper right after the name (the name is already there)', () => {
        expect(plainNames("Saved to the Bin as 'Diner wide' [Bin id ba-249f8301-195].", BIN))
            .toBe("Saved to the Bin as 'Diner wide'.");
        expect(plainNames('Diner wide (ba-249f8301-195) is the one.', BIN)).toBe('Diner wide is the one.');
    });
    it('a wrapper with no name before it becomes the name', () => {
        expect(plainNames('The still (id ba-249f8301-195) is ready.', BIN)).toBe('The still ("Diner wide") is ready.');
    });
    it('swaps a known MediaKey too', () => {
        expect(plainNames('I wired shot-video:p:s2:t1 onto Shot 3.', BIN)).toBe('I wired "Rooftop push-in" onto Shot 3.');
    });
    it('an id the Bin no longer holds is never shown raw', () => {
        const out = plainNames('Rename ba-deadbeef-999 now? And [id ba-12345678-abc].', BIN);
        expect(out).not.toMatch(/ba-/);
        expect(out).toContain('a Bin item');
    });
    it('an unnamed item gets a plain stand-in, not its id', () => {
        expect(binItemName(BIN[2])).toBe('an unnamed Bin item');
        expect(plainNames('Use ba-0f0f0f0f-aaa?', BIN)).toBe('Use "an unnamed Bin item"?');
    });
    it('text with no ids is unchanged (no false swaps on ordinary words)', () => {
        const t = 'Shot 1A of Scene 2 — the bar-room fight, take 3. Baba-ganoush on the table.';
        expect(plainNames(t, BIN)).toBe(t);
    });
});

describe('the loop shows names, the model keeps the raw words', () => {
    beforeEach(() => { __resetADJobs(); __setBinNameReader(() => BIN); });

    it('reply text pin: no "ba-…" id reaches the director', async () => {
        const turns: ADLoopTurn[] = [{ role: 'user', content: 'what is in my bin?' }];
        const replies = [
            '```ad-action\n{"tool":"listBin","args":{}}\n```',
            'Your Bin has ba-249f8301-195 and ba-1730000000000-abc123 — want me to rename ba-249f8301-195?',
        ];
        let i = 0;
        await runADLoop({
            askModel: async () => replies[Math.min(i++, replies.length - 1)],
            addTurn: (t) => { turns.push(t); },
            onApproval: () => {},
            getTurns: () => turns,
        });
        const shown = turns.filter((t) => !t.hidden && t.role === 'assistant');
        const words = shown.map((t) => `${t.content}\n${t.step ?? ''}`).join('\n');
        expect(words).toContain('"Diner wide"');
        expect(words).toContain('"Rooftop push-in"');
        expect(words).not.toMatch(/\bba-[0-9a-z]/i);
        // The model's own hidden note still carries the id it needs for its next tool call.
        const hidden = turns.filter((t) => t.hidden).map((t) => t.content).join('\n');
        expect(hidden).toContain('ba-249f8301-195');
    });

    it('plainNamesNow reads the live Bin through the registered reader', () => {
        expect(plainNamesNow('ba-249f8301-195')).toBe('"Diner wide"');
        __setBinNameReader(null);
        expect(plainNamesNow('ba-249f8301-195')).toBe('a Bin item');
    });
});

describe('the house rule', () => {
    it('tells every character to name Bin items, never ids', () => {
        expect(AD_OPERATIONS).toMatch(/A Bin item is its name/);
        expect(AD_OPERATIONS).toMatch(/never its id \("ba-…"\)/);
    });
});
