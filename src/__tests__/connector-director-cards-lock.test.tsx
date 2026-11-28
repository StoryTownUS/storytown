// @vitest-environment jsdom
/* connector-director-cards (owner 2026-11-27: "fix it, those are big blockers"). The local Claude Code connector
   (scripts/ad-mcp-live-bridge.ts → ad-mcp-live-bridge-hook) has no AD chat words, so:
   A. "First frame or Ingredients?" → a choice card in the app; the director's click IS the answer; no click → nothing.
   B. every card that needs the director opens the AD window + a "waiting for you" pop-up with [Open the AD].
   C. the picture Go-ahead shows its own card line (engine · size; no $ — NO-PRICES lock) before any click.
   Plus: the Start-from ask names the engine the call PASSED. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const executeADTool = vi.fn();
vi.mock('@/lib/assistant-director/ad-executor', async (orig) => ({ ...(await orig<object>()), executeADTool: (...a: unknown[]) => executeADTool(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/assistant-director/ad-state-report', async (orig) => ({
    ...(await orig<typeof import('@/lib/assistant-director/ad-state-report')>()),
    gatherStateReport: vi.fn(async () => 'WHAT IS TRUE RIGHT NOW — test report'),
}));
const toastFn = vi.fn((..._a: unknown[]) => 'popup-1');
const dismiss = vi.fn();
vi.mock('@/hooks/use-app-toast', () => ({ toast: Object.assign((...a: unknown[]) => toastFn(...a), { dismiss: (...a: unknown[]) => dismiss(...a) }) }));

import { installADMcpLiveBridge, NOT_CHOSEN, WAITING_TITLE } from '@/lib/assistant-director/ad-mcp-live-bridge-hook';
import { useAssistantDirector } from '@/lib/assistant-director/use-assistant-director';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { askDirectorStart, startFromPrecheck, startPickedOnCard, ASK_START, newShotStartGate } from '@/lib/assistant-director/ad-muybridge-tools';
import { useProjectStore } from '@/stores/project-store';
import { AssistantDirectorOverlay } from '@/components/assistant-director/AssistantDirectorOverlay';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => new Promise((r) => setTimeout(r, 0));
const ASK_DIRECTOR = { status: 'error', result: { ok: false, message: askDirectorStart('MiniMax H3 Max Turbo'), errorKind: 'ask-director' } };
const PAY = { status: 'needs-approval', tool: 'makeSegment', args: { segmentId: 'seg-1', startFrom: 'ingredients' }, prompt: 'Make Shot 1J with MiniMax H3 Max Turbo? Go ahead?' };
const RAN = { status: 'done', result: { ok: true, message: 'Started — Shot 1J.' } };

async function mountChat() {
    const current: { ad?: ReturnType<typeof useAssistantDirector> } = {};
    const Probe = () => { current.ad = useAssistantDirector(); return null; };
    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(<Probe />); });
    return { get ad() { return current.ad!; } };
}

beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    window.localStorage.setItem('storytown-ad-mcp-live-bridge', 'on');
    executeADTool.mockReset(); toastFn.mockClear(); dismiss.mockClear();
    useADConversationStore.getState().setPending(null);
    useADConversationStore.setState({ overlayOpen: false });
    installADMcpLiveBridge();
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('A — the connector asks the director for Start from on a choice card', () => {
    it('choice card shown → click Ingredients → the re-run carries THAT choice (counted as the director\'s words) → Go ahead → runs', async () => {
        const chat = await mountChat();
        let pickDuringRerun: unknown;
        executeADTool
            .mockResolvedValueOnce(ASK_DIRECTOR)
            .mockImplementationOnce(async () => { pickDuringRerun = startPickedOnCard.tool; return PAY; })
            .mockResolvedValueOnce(RAN);
        // the outside Claude even passed its own startFrom — the director's click replaces it
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'makeSegment', args: { segmentId: 'seg-1', engine: 'MiniMax H3 Max Turbo', startFrom: 'first-frame' } });
        await flush();
        const card = useADConversationStore.getState().pending!;
        expect(card.prompt).toMatch(/start from First frame or Ingredients\?/);
        expect(card.choices?.map((c) => c.label)).toEqual(['First frame', 'Ingredients']);
        await act(async () => { await chat.ad.approvePending('ingredients'); });
        await flush();
        expect(executeADTool.mock.calls[1][0]).toEqual({ tool: 'makeSegment', args: { segmentId: 'seg-1', engine: 'MiniMax H3 Max Turbo', startFrom: 'ingredients' } });
        expect(pickDuringRerun).toBe('ingredients');
        expect(useADConversationStore.getState().pending?.prompt).toBe(PAY.prompt); // then the normal Go-ahead card
        await act(async () => { await chat.ad.approvePending(); });
        const out = await p;
        expect(executeADTool).toHaveBeenCalledTimes(3);
        expect(executeADTool.mock.calls[2][1]).toMatchObject({ approved: true });
        expect(out.result.ok).toBe(true);
        expect(startPickedOnCard.tool).toBeNull(); // cleared after the one call it answered
    });

    it('Not now / no click in 10 min → nothing made or spent (one executor call only)', async () => {
        const chat = await mountChat();
        executeADTool.mockResolvedValueOnce(ASK_DIRECTOR);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'setStartFrom', args: { shot: '1J', startFrom: 'first-frame' } });
        await flush();
        act(() => chat.ad.rejectPending());
        expect((await p).result.message).toBe(NOT_CHOSEN);

        vi.useFakeTimers();
        executeADTool.mockResolvedValueOnce(ASK_DIRECTOR);
        const q = window.__adMcpLiveBridge!.callTool({ tool: 'setStartFrom', args: { shot: '1J', startFrom: 'first-frame' } });
        await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
        expect((await q).result.message).toMatch(/^The director did not pick First frame or Ingredients — nothing was made or spent\./);
        expect(executeADTool).toHaveBeenCalledTimes(2);
        expect(useADConversationStore.getState().pending).toBeNull();
    });

    it('the card pick counts as the director\'s words in THE gate; without it the words check still refuses', () => {
        expect(startFromPrecheck({ startFrom: 'first-frame' }, 'make it')).toMatch(new RegExp(`^${ASK_START.replace(/[?]/g, '\\?')}`));
        startPickedOnCard.tool = 'first-frame';
        try { expect(startFromPrecheck({ startFrom: 'first-frame' }, 'make it')).toBeNull(); } finally { startPickedOnCard.tool = null; }
    });

    it('the refusal names the engine the call PASSED, not the shot\'s old one', () => {
        useProjectStore.setState({ project: { ...(useProjectStore.getState().project ?? {}), id: 'p1', shotRows: [{ id: 'row-1' }] } as never });
        const r = newShotStartGate({ pictureShotId: 'row-1', engine: 'No Such Engine Turbo', prompt: 'x', start: 0 });
        expect(r).toContain('No Such Engine Turbo can do both');
    });
});

describe('B — a card that needs the director is never invisible', () => {
    it('AD window closed → it opens, and a "waiting for you" pop-up with [Open the AD] stays until the answer', async () => {
        executeADTool.mockResolvedValueOnce(PAY);
        const p = window.__adMcpLiveBridge!.callTool({ tool: 'makeSegment', args: { segmentId: 'seg-1' } });
        await flush();
        expect(useADConversationStore.getState().overlayOpen).toBe(true);
        const [title, opts] = toastFn.mock.calls[0] as [string, { duration: number; action: { label: string; onClick: () => void } }];
        expect(title).toBe(WAITING_TITLE);
        expect(opts.duration).toBe(10 * 60_000); // never outlives the card's wait
        expect(opts.action.label).toBe('Open the AD');
        useADConversationStore.getState().closeOverlay(); // the director closes the AD meanwhile
        opts.action.onClick();
        expect(useADConversationStore.getState().overlayOpen).toBe(true);
        useADConversationStore.getState().pending!.decide!(false);
        await p;
        expect(dismiss).toHaveBeenCalledWith('popup-1');
    });
});

describe('C — the picture Go-ahead says its card line on the card itself', () => {
    it('engine · size words show next to Generate image before any click (no $)', async () => {
        const line = 'Make a picture? Go ahead? Nano Banana 2 · via fal.ai · 1376×768.';
        useADConversationStore.setState({ overlayOpen: true, overlayMode: 'converse', activeProjectId: null });
        useADConversationStore.getState().setPending({ call: { tool: 'generateImage', args: { prompt: 'a red apple' } }, prompt: line });
        const el = document.createElement('div'); document.body.appendChild(el);
        await act(async () => { createRoot(el).render(<AssistantDirectorOverlay />); });
        const card = document.querySelector('[data-picture-card]');
        expect(card?.textContent).toContain(line);
        expect(card?.textContent).toContain('Generate image');
        expect(card?.textContent).not.toMatch(/\$\d/);
    });
});
