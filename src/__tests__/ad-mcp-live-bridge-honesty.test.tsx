// @vitest-environment jsdom
/* MCP-HONESTY (owner "all 3", 2026-11-20): the owner's dev MCP bridge gets the AD chat's ask-first + look steps.
   The caller can never approve; the click on the app's OWN Go-ahead card (approvePending / rejectPending) decides. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const executeADTool = vi.fn();
vi.mock('@/lib/assistant-director/ad-executor', () => ({ executeADTool: (...a: unknown[]) => executeADTool(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/assistant-director/ad-state-report', async (orig) => ({
    ...(await orig<typeof import('@/lib/assistant-director/ad-state-report')>()),
    gatherStateReport: vi.fn(async () => 'WHAT IS TRUE RIGHT NOW — test report'),
}));

import { installADMcpLiveBridge, NOT_APPROVED, CALLER_APPROVAL_IGNORED, APPROVAL_GONE } from '@/lib/assistant-director/ad-mcp-live-bridge-hook';
import { useAssistantDirector } from '@/lib/assistant-director/use-assistant-director';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { HAPPENING_RULE } from '@/lib/assistant-director/ad-state-report';

const ASK = { status: 'needs-approval', tool: 'generateVideo', args: { prompt: 'a cat' }, prompt: 'Make a 5 s video? Go ahead?' };
const RAN = { status: 'done', result: { ok: true, message: 'Made the video.' } };
const flush = () => new Promise((r) => setTimeout(r, 0));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
/** The AD chat's real hook, mounted — its approvePending / rejectPending are the card's buttons. */
async function mountChat() {
    const current: { ad?: ReturnType<typeof useAssistantDirector> } = {};
    const Probe = () => { current.ad = useAssistantDirector(); return null; };
    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(<Probe />); });
    return { get ad() { return current.ad!; }, unmount: () => act(() => root.unmount()) };
}

beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    window.localStorage.setItem('storytown-ad-mcp-live-bridge', 'on');
    executeADTool.mockReset();
    useADConversationStore.getState().setPending(null);
    installADMcpLiveBridge();
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('MCP bridge — ask first, in code', () => {
    it('a caller-supplied approved:true never runs a costly tool: the card goes up, the executor is asked without approval', async () => {
        executeADTool.mockResolvedValueOnce(ASK);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'generateVideo', args: { prompt: 'a cat' } }, { approved: true });
        await flush();
        expect(executeADTool).toHaveBeenCalledTimes(1);
        expect(executeADTool.mock.calls[0][1]).not.toHaveProperty('approved');
        const pending = useADConversationStore.getState().pending;
        expect(pending?.prompt).toBe(ASK.prompt); // the AD chat's own card, its own words
        expect(useADConversationStore.getState().overlayOpen).toBe(true);
        pending!.decide!(false);
        const out = await p;
        expect(executeADTool).toHaveBeenCalledTimes(1);
        expect(out.result).toMatchObject({ ok: false, message: NOT_APPROVED });
        expect(out.approvalNote).toBe(CALLER_APPROVAL_IGNORED);
    });

    it('Not now on the card (rejectPending) → nothing runs', async () => {
        const chat = await mountChat();
        executeADTool.mockResolvedValueOnce(ASK);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'generateVideo', args: { prompt: 'a cat' } });
        await flush();
        act(() => chat.ad.rejectPending());
        const out = await p;
        expect(executeADTool).toHaveBeenCalledTimes(1);
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toBe(NOT_APPROVED);
        expect(out.note).toMatch(/^\[studio\] generateVideo FAILED: Not approved/);
        expect(useADConversationStore.getState().pending).toBeNull();
        // the chat's own decline lines are not added for the bridge's card
        expect(useADConversationStore.getState().turns.some((t) => t.content.includes('won’t do that'))).toBe(false);
    });

    it('Go ahead on the card (approvePending) → it runs once, approved, with the card words; the chat loop does not run', async () => {
        const chat = await mountChat();
        executeADTool.mockResolvedValueOnce(ASK).mockResolvedValueOnce(RAN);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'generateVideo', args: { prompt: 'a cat' } });
        await flush();
        await act(async () => { await chat.ad.approvePending(); });
        const out = await p;
        expect(executeADTool).toHaveBeenCalledTimes(2);
        expect(executeADTool.mock.calls[1]).toEqual([{ tool: 'generateVideo', args: { prompt: 'a cat' } }, { approved: true, card: ASK.prompt, source: 'axon-mcp-live' }]);
        expect(out.result).toEqual(RAN.result);
        expect(out.note).toBe('[studio] generateVideo done: Made the video.');
    });

    it('no click in 10 min → not approved, the card comes down, nothing runs', async () => {
        vi.useFakeTimers();
        executeADTool.mockResolvedValueOnce(ASK);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'generateVideo', args: {} });
        await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
        const out = await p;
        expect(executeADTool).toHaveBeenCalledTimes(1);
        expect(out.result.message).toMatch(/^Not approved by the director — nothing was spent\./);
        expect(useADConversationStore.getState().pending).toBeNull();
    });

    it('the card closed by another door → the bridge says so and ran nothing', async () => {
        executeADTool.mockResolvedValueOnce(ASK);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'generateVideo', args: {} });
        await flush();
        useADConversationStore.getState().setPending(null);
        const out = await p;
        expect(executeADTool).toHaveBeenCalledTimes(1);
        expect(out.result.message).toBe(APPROVAL_GONE);
    });

    it('Approval Off / a cap that fits = the executor\'s own gate: it runs on the first call, no card', async () => {
        executeADTool.mockResolvedValueOnce(RAN);
        const out = await window.__adMcpLiveBridge!.callTool({ tool: 'generateVideo', args: {} });
        expect(executeADTool).toHaveBeenCalledTimes(1);
        expect(useADConversationStore.getState().pending).toBeNull();
        expect(out.result.ok).toBe(true);
    });
});

describe('MCP bridge — look before acting', () => {
    it('every callTool and whoAmI answer carries the AD\'s state report, HAPPENING_RULE first', async () => {
        executeADTool.mockResolvedValueOnce(RAN);
        const out = await window.__adMcpLiveBridge!.callTool({ tool: 'readTimeline', args: {} });
        expect(out.stateReport.split('\n')[0]).toBe(HAPPENING_RULE);
        expect(out.stateReport).toContain('WHAT IS TRUE RIGHT NOW');
        const who = await window.__adMcpLiveBridge!.whoAmI();
        expect(who.stateReport.split('\n')[0]).toBe(HAPPENING_RULE);
    });
});

/* rehearsal2 G10 (2026-11-27): the picture Go-ahead opens the Generate review box (it replaced the card → the bridge said
   "closed or replaced… ran nothing" while the box's Generate made the picture, unreported). The box IS the same job. */
describe('MCP bridge — the picture card\'s Generate review box is the same job', () => {
    const PIC_ASK = { status: 'needs-approval', tool: 'generateImage', args: { prompt: 'a girl in yellow pyjamas', providerId: 'cell-a' }, prompt: 'Make a picture on Engine A · $0.04? Go ahead?' };
    const MADE = { status: 'done', result: { ok: true, message: 'Made the picture on Engine B · $0.05.', data: { image: 'k', engine: 'Engine B', costUsd: 0.05 } } };
    it('Generate in the box → the bridge runs the box\'s args once and returns what was made (engine, cost)', async () => {
        const chat = await mountChat();
        executeADTool.mockResolvedValueOnce(PIC_ASK).mockResolvedValueOnce(MADE);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'generateImage', args: { prompt: 'a girl in yellow pyjamas' } });
        await flush();
        const box = { prompt: 'a girl in yellow pyjamas', providerId: 'cell-b', aspectRatio: '3:4', quality: 'hd', windowChangedFrom: 'Engine A' };
        await act(async () => { await chat.ad.runToolApproved('generateImage', box, '🎨 Generate image'); });
        const out = await p;
        expect(out.result.message).not.toBe(APPROVAL_GONE);
        expect(executeADTool).toHaveBeenCalledTimes(2); // once by the bridge — never a second, unreported run by the chat
        expect(executeADTool.mock.calls[1]).toEqual([{ tool: 'generateImage', args: box }, { approved: true, source: 'axon-mcp-live' }]);
        expect(out.result).toEqual(MADE.result);
        expect(useADConversationStore.getState().pending).toBeNull();
    });
    it('Cancel in the box (rejectPending) → not approved, nothing ran', async () => {
        const chat = await mountChat();
        executeADTool.mockResolvedValueOnce(PIC_ASK);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'generateImage', args: { prompt: 'x' } });
        await flush();
        act(() => chat.ad.rejectPending());
        const out = await p;
        expect(executeADTool).toHaveBeenCalledTimes(1);
        expect(out.result.message).toBe(NOT_APPROVED);
    });
    it('the box\'s Generate and Cancel are wired to runToolApproved / rejectPending', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync(`${process.cwd()}/src/components/assistant-director/AssistantDirectorOverlay.tsx`, 'utf8');
        expect(src).toMatch(/onClose=\{\(\) => \{ setGenSheetPrompt\(null\); if \(pending\?\.call\.tool === 'generateImage'\) rejectPending\(\); \}\}/);
        expect(src).toMatch(/void runToolApproved\(\s*'generateImage'/);
    });
});
