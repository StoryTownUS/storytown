/* H-RT-16 (owner plan 2026-11-13) — no paid AI call without the director's ask.
   The automatic continuity check (a paid picture look after a Story Bible / shot picture) ran after AD turns with
   nobody asking, some of it on an out-of-credit OpenAI key. Now: it runs ONLY when the director switched
   "Automatic continuity checks" on in Settings → Assistant Director (default OFF); every call site that runs it on
   its own passes `{ auto: true }`; it asks the brain the director picked FIRST; every try is a Usage row. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const routeSpy = vi.fn();
// ai-switch-offer: the route goes through the ONE switch (credit-switch.ts), which needs the real AllProvidersFailedError.
vi.mock('@/lib/studio-bridge', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge')>()), route: (...a: unknown[]) => routeSpy(...a) }));
vi.mock('@/lib/studio-bridge/registry', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge/registry')>()),
    getVerifiedProvidersForCapability: (cap: string, keys: Record<string, string>) =>
        cap === 'llm-vision' ? [...(keys.OPENAI_API_KEY ? [{ id: 'openai-llm' }] : []), ...(keys.GOOGLE_AI_API_KEY ? [{ id: 'google-llm' }] : [])] : [],
    getProviderById: (id: string) => ({ organization: id === 'openai-llm' ? 'OpenAI' : 'Google', auth: { envVar: id === 'openai-llm' ? 'OPENAI_API_KEY' : 'GOOGLE_AI_API_KEY' } }),
}));
const usage = vi.fn();
vi.mock('@/lib/usage-recorder', () => ({ recordTextUsage: (...a: unknown[]) => usage(...a) }));
let brain: string | undefined;
vi.mock('@/lib/llm/llm-keys-client', () => ({ getLLMKeyBag: () => ({}), getSelectedBrain: () => brain }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));

import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useProjectStore } from '@/stores/project-store';
import { checkBibleContinuity, checkShotContinuity, checkPictureAgainstCard, askContinuityEye } from '@/lib/assistant-director/ad-continuity';
import type { BibleEntity } from '@/lib/schema';

const fetchSpy = vi.fn();
vi.stubGlobal('fetch', fetchSpy);

function walk(dir: string, out: string[] = []): string[] {
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== '_legacy') walk(p, out); }
        else if (/\.tsx?$/.test(f)) out.push(p);
    }
    return out;
}

describe('H-RT-16: the automatic continuity check is off unless the director turned it on', () => {
    beforeEach(() => { fetchSpy.mockReset(); routeSpy.mockReset(); usage.mockReset(); useADSettingsStore.setState({ autoContinuity: false }); });

    it('defaults to OFF', () => {
        useADSettingsStore.getState().reset();
        expect(useADSettingsStore.getState().autoContinuity).toBe(false);
    });

    it('off → an automatic look makes NO call (shot, Story Bible set, one card) and says nothing', async () => {
        useProjectStore.setState({ project: { shotRows: [{ id: 's1', action: 'x', media: { imageRef: 'k' } }], bibleEntities: [] } as never });
        const card = { id: 'c1', name: 'Sal', type: 'character' } as unknown as BibleEntity;
        for (const r of [await checkShotContinuity('s1', { auto: true }), await checkBibleContinuity({ auto: true }), await checkPictureAgainstCard(card, 'k', undefined, { auto: true })]) {
            expect(r).toEqual({ ok: true, issues: [], message: '' });
        }
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('on → the automatic look goes ahead (reaches its own checks)', async () => {
        useADSettingsStore.setState({ autoContinuity: true });
        useProjectStore.setState({ project: { shotRows: [], bibleEntities: [] } as never });
        expect((await checkShotContinuity('s1', { auto: true })).message).toBe('That shot has no picture to check.');
    });

    it('every call site outside ad-continuity that runs the look on its own passes { auto: true } (only the asked "lookAtAll" may not)', () => {
        const calls: string[] = [];
        for (const f of walk('src')) {
            if (f.endsWith('ad-continuity.ts')) continue;
            readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
                if (/\b(checkShotContinuity|checkBibleContinuity|checkPictureAgainstCard)\(/.test(line) && !/\{ auto: true \}/.test(line)) calls.push(`${f}:${i + 1}: ${line.trim()}`);
            });
        }
        // The one ASKED look: bibleStatus lookAtAll ("LOOK at every Story Bible picture together").
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatch(/ad-bible-tools\.ts:\d+: const v = await checkBibleContinuity\(\);/);
        const src = readFileSync('src/lib/assistant-director/ad-bible-tools.ts', 'utf8');
        const at = src.indexOf('const v = await checkBibleContinuity();');
        expect(src.slice(at - 700, at)).toMatch(/if \(args\?\.lookAtAll === true\)/); // KR-5: only the boolean true // 700: group A added a comment inside the branch
    });

    it('the switch is in Settings → Assistant Director, says it is paid, on your key, and listed in Usage', () => {
        const tab = readFileSync('src/components/settings/ADSettingsTab.tsx', 'utf8');
        expect(tab).toMatch(/name="Automatic continuity checks" on=\{s\.autoContinuity\} onToggle=\{s\.setAutoContinuity\}/);
        expect(tab).toMatch(/paid AI call on your own key/);
        expect(tab).toMatch(/Settings → Usage as &quot;Continuity check&quot;/);
        expect(tab).not.toMatch(/\$\s?\d/);
        expect(readFileSync('src/components/SettingsPanel.tsx', 'utf8')).toMatch(/'continuity-eye': 'Continuity check'/);
    });

    it('the brain the director picked is sent and asked FIRST; every try is a Usage row', async () => {
        brain = 'google:some-model';
        fetchSpy.mockResolvedValue({ ok: true, json: async () => ({ issues: [] }) });
        await askContinuityEye('card', [{ label: 'a', dataUrl: 'data:image/jpeg;base64,AA' }], 'ctx');
        expect(JSON.parse(fetchSpy.mock.calls[0][1].body).pickedProvider).toBe('google');
        brain = undefined;

        routeSpy.mockResolvedValue({ provider: 'google-llm', cost: 0.01, metadata: { text: '{"issues":[]}' } });
        const { POST } = await import('@/app/api/continuity-check/route');
        await POST({ json: async () => ({ mode: 'card', context: 'Sal', pictures: [{ label: 'a', dataUrl: 'data:image/jpeg;base64,AA' }], pickedProvider: 'google', llmKeys: { openaiKey: 'o', googleKey: 'g' } }) } as never);
        expect(routeSpy).toHaveBeenCalledTimes(1);
        expect(routeSpy.mock.calls[0][2]).toEqual({ preferredProvider: 'google-llm' });
        expect(usage).toHaveBeenCalledTimes(1);
        expect(usage.mock.calls[0][1]).toMatchObject({ task: 'continuity-eye', provider: 'google-llm' });
    }, 30_000); // first load of the real Studio Bridge package (the switch's errors)
});
