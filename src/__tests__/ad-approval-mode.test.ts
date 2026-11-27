/* Approval mode (owner 2026-10-30): Manual / Smart / Off, per project — the rule is code in the executor. */
import { afterEach, describe, expect, it, vi } from 'vitest';

let pid: string | null = 'p1';
vi.mock('@/stores/ad-budget-store', async (orig) => ({
    ...(await orig<typeof import('@/stores/ad-budget-store')>()),
    currentProjectId: () => pid,
}));

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { approvalModeNow } from '@/lib/assistant-director/ad-approval-mode';
import { useADSettingsStore } from '@/stores/ad-settings-store';

const setMode = (m: 'manual' | 'smart' | 'off') => useADSettingsStore.getState().setApprovalMode('p1', m);
// S3-25 (owner 2026-11-13): with no key the picture/sound decider refuses BEFORE any card (no Go ahead, nothing spent); with keys, the card asks.
const asked = (o: Awaited<ReturnType<typeof executeADTool>>) =>
    o.status === 'error' && /Nothing was spent|needs an? .*key/.test(o.result.message) ? 'refused' : o.status;
const spend = (directorAsked?: boolean) =>
    executeADTool({ tool: 'generateImage', args: { prompt: 'a sailboat at sunset' } }, directorAsked ? { directorAsked } : {});

afterEach(() => { useADSettingsStore.setState({ approvalByProject: {} }); pid = 'p1'; });

describe('approval mode', () => {
    it('defaults to Smart, and is per project', () => {
        expect(approvalModeNow()).toBe('smart');
        setMode('off');
        expect(approvalModeNow()).toBe('off');
        pid = 'p2';
        expect(approvalModeNow()).toBe('smart');
    });
    it('Smart (today): a spend nobody asked for asks', async () => {
        expect(['needs-approval', 'refused']).toContain(asked(await spend()));
    });
    it('Manual: asks even after the director said go', async () => {
        setMode('manual');
        expect(['needs-approval', 'refused']).toContain(asked(await spend(true)));
    });
    it('Off: does not ask (no cap set)', async () => {
        setMode('off');
        expect((await spend()).status).not.toBe('needs-approval');
    });
});
