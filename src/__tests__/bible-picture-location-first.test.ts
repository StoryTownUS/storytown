/* Location first (Alejandro, 2026-10-15): a prop that lives in a place is pictured ON that place —
   it waits for the place's picture and sends it as a reference. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useProjectStore } from '@/stores/project-store';

vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ googleKey: 'g' }), getUserApiKey: () => 'g' }));
vi.mock('@/lib/ai/model-registry', () => ({ resolveModel: () => 'nano-banana-model' }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/lib/fetchAI', () => ({ recordUsageFromResponse: () => {} }));
vi.mock('@/lib/bible-media', () => ({ persistBibleImage: async () => true }));
vi.mock('@/lib/media-store', () => ({ getMedia: async () => null }));
const sent: Array<Record<string, unknown>> = [];
beforeEach(() => {
    sent.length = 0;
    globalThis.fetch = vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? '{}'); sent.push(body);
        const o = (body.objects ?? [])[0];
        return { ok: true, json: async () => ({ characters: [], locations: [], objects: o ? [{ id: o.id, imageUrl: 'https://x/prop.png' }] : [] }) } as Response;
    }) as unknown as typeof fetch;
    useProjectStore.getState().newProject('Untitled');
});

describe('makeBibleCardPicture — props live in their location', () => {
    it('waits for the location picture first', async () => {
        const { makeBibleCardPicture } = await import('@/lib/bible-picture');
        const st = useProjectStore.getState();
        const cafe = st.addBibleEntity('location', 'Paris Café', 'white marble tables');
        const croissant = useProjectStore.getState().addBibleEntity('object', 'Croissant', 'golden', { homeLocationId: cafe.id });
        const r = await makeBibleCardPicture(croissant.id);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Make Paris Café's picture first/);
        expect(sent).toHaveLength(0);
    });

    it('sends the location picture and name with the prop', async () => {
        const { makeBibleCardPicture } = await import('@/lib/bible-picture');
        const st = useProjectStore.getState();
        const cafe = st.addBibleEntity('location', 'Paris Café', 'white marble tables', { imageUrl: 'data:image/jpeg;base64,AAA' });
        const croissant = useProjectStore.getState().addBibleEntity('object', 'Croissant', 'golden', { homeLocationId: cafe.id });
        const r = await makeBibleCardPicture(croissant.id);
        expect(r.ok).toBe(true);
        const obj = (sent[0].objects as Array<Record<string, unknown>>)[0];
        expect(obj.settingName).toBe('Paris Café');
        expect(obj.settingImageUrl).toBe('data:image/jpeg;base64,AAA');
    });

    it('a prop the character brings goes alone (no setting)', async () => {
        const { makeBibleCardPicture } = await import('@/lib/bible-picture');
        const badge = useProjectStore.getState().addBibleEntity('object', 'Spy Badge', 'brass');
        await makeBibleCardPicture(badge.id);
        const obj = (sent[0].objects as Array<Record<string, unknown>>)[0];
        expect(obj.settingName).toBeUndefined();
    });
});
