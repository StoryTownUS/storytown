import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/bible-auto-roll/route';
import { NextRequest } from 'next/server';

// The route no longer calls routeImage — it dispatches through the Studio Bridge's
// route() with a keyBag built by keyBagFromRequest(body). Mock the bridge's route()
// directly, and no-op next/server's after() (respondWithUsage calls it outside a
// real request scope in tests, which otherwise throws).
vi.mock('@/lib/studio-bridge', () => ({
    route: vi.fn(),
}));

vi.mock('next/server', async (importOriginal) => {
    const actual = await importOriginal<typeof import('next/server')>();
    return {
        ...actual,
        after: (_fn: () => void) => {
            // no-op: skip the post-flush Supabase write in tests (no request scope)
        },
    };
});

import { route } from '@/lib/studio-bridge';

// Helper to create a mock NextRequest
function createRequest(body: any): NextRequest {
    return new NextRequest('http://localhost:3000/api/bible-auto-roll', {
        method: 'POST',
        body: JSON.stringify(body)
    });
}

describe('bible-auto-roll integration (Finding 13)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // getAvailableProviders() (src/lib/providers/index.ts) checks process.env to
        // decide which provider is "available" for auto-selection — FAL_KEY here makes
        // fal-nano-banana the chosen provider (GOOGLE_AI_API_KEY unset).
        process.env.FAL_KEY = "test";
        delete process.env.GOOGLE_AI_API_KEY;
    });

    it('uses studio-bridge route() and returns expected shape on success', async () => {
        const mockRoute = route as any;
        mockRoute.mockResolvedValueOnce({
            provider: 'fal-nano-banana',
            capability: 'text-to-image',
            outputUrl: 'http://example.com/character.png',
            outputBase64: 'fake-base64',
            cost: 0.15,
        });

        const req = createRequest({
            characters: [
                {
                    id: 'char-1',
                    name: 'Test Character',
                    appearance: { gender: 'female', raceOrSpecies: 'Human' }
                }
            ],
            locations: [],
            objects: [],
            // The user's own fal.ai key, the way keyBagFromRequest(body) reads it
            // (body.providerKeys.<clientField> → KeyBag's FAL_KEY).
            providerKeys: { falKey: 'fal_test_key_123' },
        });

        const response = await POST(req);
        const data = await response.json();

        // (a) Assert route() was called
        expect(mockRoute).toHaveBeenCalledTimes(1);
        const callArg = mockRoute.mock.calls[0][0];
        expect(callArg.capability).toBe('text-to-image');
        expect(callArg.prompt).toContain('Test Character');
        expect(callArg.aspectRatio).toBe('3:4'); // charConfig size

        // (b) Assert response shape matches what client expects
        expect(data).toHaveProperty('characters');
        expect(data).toHaveProperty('locations');
        expect(data).toHaveProperty('objects');
        expect(data.characters).toHaveLength(1);
        expect(data.characters[0]).toEqual({
            id: 'char-1',
            imageUrl: 'http://example.com/character.png'
        });
    });

    it('preserves per-entity error field when route() throws', async () => {
        const mockRoute = route as any;
        mockRoute.mockRejectedValueOnce(new Error('Simulated fal.ai error'));

        const req = createRequest({
            locations: [
                {
                    id: 'loc-1',
                    name: "Test Location", keyFeatures: []
                }
            ],
            characters: [],
            objects: [],
            providerKeys: { falKey: 'fal_test_key_123' },
        });

        const response = await POST(req);
        const data = await response.json();

        // (c) Assert per-entity error field is preserved
        expect(data).toHaveProperty('locations');
        expect(data.locations).toHaveLength(1);
        expect(data.locations[0]).toEqual({
            id: 'loc-1',
            imageUrl: null,
            error: 'Simulated fal.ai error'
        });
    });
});
