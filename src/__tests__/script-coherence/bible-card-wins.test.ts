/* LOCK (owner 2026-11-16, Step 4b): the Bible picture is built from the CARD. Live: Amanda's card said age 30s, the
   AD's portrait words said "A woman in her fifties… dark hair greying at the temples" and the picture followed.
   Words that contradict a filled card field are refused BEFORE any picture is asked for (no model call); words that
   only fill what the card leaves empty are allowed. Both doors: the AD (makeBibleCardPicture) and the route (buttons). */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/studio-bridge', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge')>()), route: vi.fn() }));
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }));

import { route } from '@/lib/studio-bridge';
import { NextRequest } from 'next/server';
import { contradictsCard } from '@/lib/bible-card-check';
import { useProjectStore } from '@/stores/project-store';
import * as bibleActions from '@/lib/bible-actions';

const AD_WORDS = 'A woman in her fifties, sharp-eyed and composed. Dark hair greying at the temples.';
const AMANDA = { name: 'Amanda', age: '30s', gender: 'female', look: 'Gorgeous. Mascara smeared beneath her eyes from the night before.' };

beforeEach(() => vi.mocked(route).mockReset());

describe('Step 4b — the card wins over the words added to a character picture', () => {
    it('card age 30s + "in her fifties" → refused with the plain reason', () => {
        expect(contradictsCard(AMANDA, AD_WORDS)).toMatch(/^Those words contradict Amanda's Story Bible card \(the card says age 30s, the words say in her fifties\)\. The card wins — nothing was made\./);
        expect(contradictsCard(AMANDA, 'A man with a beard')).toMatch(/the words describe a man/);
        expect(contradictsCard({ ...AMANDA, look: 'Long blonde hair.' }, 'jet black hair')).toMatch(/different hair colour/);
    });

    it('empty card fields → the words are allowed (they only ADD)', () => {
        expect(contradictsCard({ name: 'Amanda' }, AD_WORDS)).toBeNull();
        expect(contradictsCard(AMANDA, 'Dark hair, a silk robe, early morning light.')).toBeNull();
        expect(contradictsCard(AMANDA, 'She looks 35-year-old tired.')).toBeNull();
        expect(contradictsCard(AMANDA, undefined)).toBeNull();
    });

    it('the AD door: makeBibleCardPicture stops before ANY call (no fetch, no route)', async () => {
        const st = useProjectStore.getState();
        st.newProject('QTD Test 4');
        const e = bibleActions.createEntry('character', 'Amanda', { look: AMANDA.look }, { age: '30s', gender: 'female' });
        const fetchSpy = vi.fn();
        (globalThis as any).fetch = fetchSpy;
        const { makeBibleCardPicture } = await import('@/lib/bible-picture');
        const r = await makeBibleCardPicture(e.id, 'change', AD_WORDS);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/contradict Amanda's Story Bible card/);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(route).not.toHaveBeenCalled();
    });

    it('the button door: the route refuses the contradicting note with no model call', async () => {
        const { POST } = await import('@/app/api/bible-auto-roll/route');
        const res = await POST(new NextRequest('http://localhost:3000/api/bible-auto-roll', { method: 'POST', body: JSON.stringify({
            characters: [{ id: 'c1', name: 'Amanda', appearance: { gender: 'female', age: '30s', clothing: '' }, profileText: AMANDA.look }],
            locations: [], objects: [], userNote: AD_WORDS, providerKeys: { falKey: 'fal_test' },
        }) }));
        expect(res.status).toBe(422);
        expect((await res.json()).error).toMatch(/the card says age 30s/);
        expect(route).not.toHaveBeenCalled();
    });
});
