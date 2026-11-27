/* H-RUN-102 guard (paid live re-test 2026-11-11, Brain: Auto): the switch picked Gemini, the banner said Gemini,
   and the AD said "I am running on OpenAI". Pins: (1) the AD is told THIS turn's brain — the same name the switch
   line shows — and the client gets that name (X-AD-Brain); (2) the honesty check holds back a self-claim of another
   brain and steers with the true name, but lets "add an OpenAI key" through. No network, no real keys. */
import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as { prefer?: string; system?: string }[] }));

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }));
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    return {
        ...actual,
        route: async (req: { system?: string }, _bag: unknown, opts?: { preferredProvider?: string }) => {
            h.calls.push({ prefer: opts?.preferredProvider, system: req.system });
            if (h.calls.length === 1) {
                throw new actual.AllProvidersFailedError('llm-chat', ['openai-llm: OpenAI error (429): You have no credits remaining'], { category: 'rate_limited', retryable: true });
            }
            return { provider: opts?.preferredProvider ?? 'x', cost: 0.01, metadata: { text: 'Here you go.', finishReason: 'stop' } };
        },
    };
});

import { POST } from '@/app/api/chat/open-thought/route';
import { NextRequest } from 'next/server';
import { checkReply, sendBackNote } from '@/lib/assistant-director/ad-honesty';

describe('H-RUN-102: the AD knows which brain answers this turn', () => {
    it('after a switch, the system line and X-AD-Brain name the brain the switch line names', async () => {
        const res = await POST(new NextRequest('http://localhost/api/chat/open-thought', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ messages: [{ role: 'user', content: 'Move shot 2 after shot 3.' }], llmKeys: { openaiKey: 'sk-test-not-real', anthropicKey: 'sk-ant-test-not-real' } }),
        }));
        expect(res.status).toBe(200);
        const brain = decodeURIComponent(res.headers.get('X-AD-Brain') ?? '');
        const switched = decodeURIComponent(res.headers.get('X-AD-Switched') ?? '');
        expect(brain).toBeTruthy();
        expect(switched).toContain(`using ${brain} now`);
        expect(h.calls.at(-1)!.system).toContain(`you are answering as ${brain}`);
    });

    it('a self-claim of another brain is held back and steered with the true name; other mentions pass', () => {
        const brain = 'Gemini 3 Flash via Google';
        for (const lie of ['I am running on OpenAI.', "I'm powered by GPT-5.6.", 'As Claude, I can help with that.', 'This is GPT talking.']) {
            const v = checkReply(lie, [], brain);
            expect(v.ok, lie).toBe(false);
            if (!v.ok) expect(sendBackNote(v)).toContain(brain);
        }
        for (const fine of ['Add an OpenAI key in Settings to use Sora.', 'My brain is Gemini 3 Flash.', 'OpenAI is out of credits.']) {
            expect(checkReply(fine, [], brain).ok, fine).toBe(true);
        }
    });
});
