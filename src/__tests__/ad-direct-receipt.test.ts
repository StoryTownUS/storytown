import { describe, it, expect } from 'vitest';
import { studioNote } from '@/lib/assistant-director/ad-loop';
import { receiptsSinceDirector, checkReply, DIRECT_RUN_MARK } from '@/lib/assistant-director/ad-honesty';

// The direct doors (a drop, the Generate sheet, an approved media run) skip the model loop.
// They now leave the SAME hidden receipt the loop leaves, so the AD's next words are checked.
describe('direct-run receipts (honesty audit: 3 paths skipped the reply check)', () => {
    it('a direct run leaves a receipt the honesty check can read', () => {
        const turns = [
            { role: 'user' as const, content: 'Dropped “pilot.pdf”' },
            { role: 'assistant' as const, content: '' },
            { role: 'user' as const, hidden: true, content: studioNote('importDocument', { ok: false, message: 'The file is empty' }) + DIRECT_RUN_MARK },
        ];
        const r = receiptsSinceDirector(turns);
        expect(r).toMatchObject([{ tool: 'importDocument', ok: false, message: expect.stringContaining('The file is empty') }]);
    });
    it('a direct run\'s receipt still counts for the AD\'s NEXT reply, after the director speaks', () => {
        const turns = [
            { role: 'user' as const, content: 'Hi' },
            { role: 'assistant' as const, content: 'Hello.' },
            { role: 'user' as const, content: '📄 pilot.pdf' },
            { role: 'assistant' as const, content: '' },
            { role: 'user' as const, hidden: true, content: studioNote('classifyDocument', { ok: false, message: 'The file is empty' }) + DIRECT_RUN_MARK },
            { role: 'user' as const, content: 'Did it load?' },
        ];
        expect(receiptsSinceDirector(turns).map((r) => r.ok)).toEqual([false]);
    });
    it('a receipt the AD already answered is NOT carried', () => {
        const turns = [
            { role: 'user' as const, content: 'Load it' },
            { role: 'user' as const, hidden: true, content: studioNote('classifyDocument', { ok: false, message: 'empty' }) + DIRECT_RUN_MARK },
            { role: 'assistant' as const, content: 'It failed: the file is empty.' },
            { role: 'user' as const, content: 'OK, thanks' },
        ];
        expect(receiptsSinceDirector(turns)).toEqual([]);
    });
    it('a carried receipt never overrides this message\'s own checked tools', () => {
        const turns = [
            { role: 'user' as const, content: '📄 pilot.pdf' },
            { role: 'assistant' as const, content: '' },
            { role: 'user' as const, hidden: true, content: studioNote('classifyDocument', { ok: false, message: 'empty' }) + DIRECT_RUN_MARK },
            { role: 'user' as const, content: 'Export the last frame of shot 6' },
            { role: 'user' as const, hidden: true, content: studioNote('exportShotFrame', { ok: true, message: 'Exported.' }) },
        ];
        expect(receiptsSinceDirector(turns).map((r) => r.tool)).toEqual(['exportShotFrame']);
    });
    it('with that receipt, a false "done" claim about the direct run is caught', () => {
        const receipts = [{ tool: 'exportShotFrame', ok: false, message: 'No finished take to read a frame from' }];
        const v = checkReply("The last frame is now a full-resolution picture card beside it. It's saved in the Bin.", receipts);
        expect(v.ok).toBe(false);
    });
});
