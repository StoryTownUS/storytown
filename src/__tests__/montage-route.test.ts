import { describe, it, expect, vi } from 'vitest';

// The AI's first answer MISSES the vague century (no question, no picks) — what he saw on the 2nd run.
const calls: { system: string }[] = [];
vi.mock('@/lib/llm/llmClient', () => ({
    generateText: vi.fn(async (o: { system: string }) => {
        calls.push(o);
        if (calls.length === 1) return { text: JSON.stringify({ title: 'T', moments: [
            { heading: 'EXT. DIFFERENT CENTURY - DAY', action: 'Nous catches it in a completely different century.' },
            { heading: 'EXT. CLOUDS - DAY', action: 'They fall through the clouds.' },
        ] }), _usage: { estimatedCost: 0.001 } };
        return { text: JSON.stringify({ moments: [{ index: 0, suggestions: ['EXT. ANCIENT ROME FORUM - DAY', 'INT. VOID - TIMELESS', 'EXT. VIKING LONGSHIP - DAWN'] }] }), _usage: { estimatedCost: 0.0005 } };
    }),
}));

import { POST } from '@/app/api/montage-breakdown/route';

describe('montage-breakdown route — the AI missed the vague place', () => {
    it('asks the question anyway and fetches picks in one extra call', async () => {
        const req = new Request('http://x/api/montage-breakdown', { method: 'POST', body: JSON.stringify({
            title: 'T', paragraph: 'Nous catches it in a completely different century. They fall through the clouds.', llmKeys: { googleKey: 'k' },
        }) });
        const res = await POST(req as never);
        const d = await res.json();
        expect(res.status).toBe(200);
        expect(calls).toHaveLength(2);
        expect(calls[1].system).toMatch(/location scout/);
        const m0 = d.proposal.moments[0];
        expect(m0.question).toMatch(/isn.t a place a crew can find/);
        expect(m0.suggestions).toEqual(['EXT. ANCIENT ROME FORUM - DAY', 'EXT. VIKING LONGSHIP - DAWN']);
        expect(d.proposal.moments[1].question).toBeUndefined();
        expect(d._usageExtra).toHaveLength(1);
    });
});
