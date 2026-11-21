import { describe, it, expect } from 'vitest';
import { checkReply, statesOrder, type ADReceipt } from '@/lib/assistant-director/ad-honesty';

const READ: ADReceipt = { tool: 'readPlayOrder', ok: true, message: 'Play order: Shot 1, Shot 2, Shot 3' };
const MOVED: ADReceipt = { tool: 'setTimelineOrder', ok: true, message: 'Moved Shot 3 (checked). Play order now: 1, 3, 2' };
const READ_FAILED: ADReceipt = { tool: 'readPlayOrder', ok: false, message: 'Muybridge is not open' };

describe('unread state — the order said from memory (live miss 2026-10-26)', () => {
    it('the live sentence is caught when nothing looked this message', () => {
        const v = checkReply('The order is already 1 → 3 → 2, so nothing needs to move.', []);
        expect(v.ok).toBe(false);
        if (!v.ok) expect(v.kind).toBe('unread-state');
    });
    it('passes once the AD looked this message', () => {
        expect(checkReply('The order is already 1 → 2 → 3, so nothing needs to move.', [READ]).ok).toBe(true);
    });
    it('a move that read the order back counts as a look', () => {
        expect(checkReply('Shot 3 now plays right after Shot 1. The order is 1 → 3 → 2.', [MOVED]).ok).toBe(true);
    });
    it('a FAILED read is not a look', () => {
        const v = checkReply('The current order is 1, 2, 3.', [READ_FAILED]);
        expect(v.ok).toBe(false);
    });
    it.each([
        'Right now the play order is Shot 1, Shot 3, Shot 2.',
        'Shot 3 already plays right after Shot 1.',
        'The sequence reads 1 → 3 → 2.',
        'Shot 2 plays right after Shot 1.',
    ])('caught without a look: %s', (s) => {
        expect(statesOrder(s)).toBe(true);
        expect(checkReply(s, []).ok).toBe(false);
    });
    it.each([
        'Want me to put Shot 3 right after Shot 1?',
        "I'd suggest 1 → 3 → 2 for a stronger opening.",
        'Earlier the order was 1, 3, 2.',
        'If you say yes, I will check the order first.',
        'Shot 3 is a close-up of the cellist.',
    ])('not a state claim: %s', (s) => {
        expect(statesOrder(s)).toBe(false);
    });
});
