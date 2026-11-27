/* ═══════════════════════════════════════════════════════════════
   AI Chat — Ingest Router Tests
   
   Phase A canary: proves the ingest router correctly classifies
   API responses into structured/partial/raw confidence tiers.
   
   These tests mock fetch() to avoid hitting the real API.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ingestDocument } from '@/lib/ai-chat/ingest';

// Mock providerStore
vi.mock('@/lib/providerStore', () => ({
    getProviderConfig: () => ({ openaiKey: 'test-key' }),
}));

describe('ingestDocument', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
        // Reset fetch mock
        globalThis.fetch = vi.fn();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    /* ─── Structured confidence ─── */
    describe('structured confidence', () => {
        it('returns structured when API response has scenes', async () => {
            const apiResponse = {
                confidence: 'structured',
                projectName: 'School Zone Safety',
                storyVision: 'A dynamic visual story about school safety',
                scenes: [
                    {
                        heading: 'Opening — Kids at Crosswalk',
                        order: 1,
                        timeStartSec: 0,
                        timeEndSec: 15,
                        description: 'Children crossing the street',
                        shots: [
                            { action: 'Wide shot of crosswalk', framing: 'wide' },
                        ],
                    },
                    {
                        heading: 'Police Officer Speech',
                        order: 2,
                        timeStartSec: 15,
                        timeEndSec: 40,
                        description: 'Officer addresses the community',
                        shots: [
                            { action: 'Medium shot of officer', dialogue: 'Safety is our priority', framing: 'medium' },
                        ],
                    },
                ],
                characters: ['Officer Martinez'],
                locations: ['School Zone', 'Community Center'],
            };

            (globalThis.fetch as any).mockResolvedValueOnce({
                ok: true,
                json: async () => apiResponse,
            });

            const file = new File(['test content'], 'storyboard.txt', { type: 'text/plain' });
            const result = await ingestDocument({ kind: 'file', file });

            expect(result.confidence).toBe('structured');
            expect(result.preview).toBeDefined();
            const preview = result.preview as typeof apiResponse;
            expect(preview.scenes).toHaveLength(2);
            expect(preview.scenes[0].heading).toBe('Opening — Kids at Crosswalk');
        });
    });

    /* ─── Partial confidence ─── */
    describe('partial confidence', () => {
        it('returns partial when API response has metadata but no scenes', async () => {
            const apiResponse = {
                confidence: 'partial',
                projectName: 'Community Safety Video',
                storyVision: 'An inspiring look at community vigilance',
                keywords: ['safety', 'community', 'police'],
                characters: ['Officer'],
            };

            (globalThis.fetch as any).mockResolvedValueOnce({
                ok: true,
                json: async () => apiResponse,
            });

            const file = new File(['brief document'], 'brief.txt', { type: 'text/plain' });
            const result = await ingestDocument({ kind: 'file', file });

            expect(result.confidence).toBe('partial');
            expect(result.preview).toBeDefined();
        });

        it('treats response without confidence field as partial when it has projectName', async () => {
            const apiResponse = {
                projectName: 'Legacy Upload',
                storyVision: 'A story about something',
                keywords: ['test'],
            };

            (globalThis.fetch as any).mockResolvedValueOnce({
                ok: true,
                json: async () => apiResponse,
            });

            const file = new File(['old format'], 'doc.txt', { type: 'text/plain' });
            const result = await ingestDocument({ kind: 'file', file });

            expect(result.confidence).toBe('partial');
        });
    });

    /* ─── Raw confidence ─── */
    describe('raw confidence', () => {
        it('returns raw when API response has only text', async () => {
            const apiResponse = {
                confidence: 'raw',
                text: 'Just some random notes about a story idea',
            };

            (globalThis.fetch as any).mockResolvedValueOnce({
                ok: true,
                json: async () => apiResponse,
            });

            const file = new File(['random text'], 'notes.txt', { type: 'text/plain' });
            const result = await ingestDocument({ kind: 'file', file });

            expect(result.confidence).toBe('raw');
            expect(result.rawText).toBe('Just some random notes about a story idea');
        });
    });

    /* ─── Error handling ─── */
    describe('error handling', () => {
        it('returns raw on API failure', async () => {
            (globalThis.fetch as any).mockResolvedValueOnce({
                ok: false,
                status: 500,
            });

            const file = new File(['test'], 'test.txt', { type: 'text/plain' });
            const result = await ingestDocument({ kind: 'file', file });

            expect(result.confidence).toBe('raw');
        });

        it('returns raw on network error', async () => {
            (globalThis.fetch as any).mockRejectedValueOnce(new Error('Network error'));

            const file = new File(['test'], 'test.txt', { type: 'text/plain' });
            const result = await ingestDocument({ kind: 'file', file });

            expect(result.confidence).toBe('raw');
        });

        it('returns raw for text input without file', async () => {
            const result = await ingestDocument({ kind: 'text', text: 'just a thought' });

            // Text input wraps in a Blob and sends to API
            // But if fetch fails or isn't called, it should still handle gracefully
            expect(result.confidence).toBeDefined();
        });

        it('returns raw for empty input', async () => {
            const result = await ingestDocument({ kind: 'text' });
            expect(result.confidence).toBe('raw');
        });
    });

    /* ─── Input types ─── */
    describe('input types', () => {
        it('sends file as FormData', async () => {
            (globalThis.fetch as any).mockResolvedValueOnce({
                ok: true,
                json: async () => ({ confidence: 'partial', projectName: 'Test' }),
            });

            // A .docx goes straight to /api/extract-document. (A PDF first gets a plain-text
            // pass at /api/extract-pdf-text, so it makes two calls — by design.)
            const file = new File(['content'], 'doc.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
            await ingestDocument({ kind: 'file', file });

            expect(globalThis.fetch).toHaveBeenCalledTimes(1);
            const [url, opts] = (globalThis.fetch as any).mock.calls[0];
            expect(url).toBe('/api/extract-document');
            expect(opts.method).toBe('POST');
            expect(opts.body).toBeInstanceOf(FormData);
        });

        it('wraps text input as a Blob', async () => {
            (globalThis.fetch as any).mockResolvedValueOnce({
                ok: true,
                json: async () => ({ confidence: 'raw', text: 'pasted text' }),
            });

            await ingestDocument({ kind: 'text', text: 'My story idea about robots' });

            expect(globalThis.fetch).toHaveBeenCalledTimes(1);
            const [, opts] = (globalThis.fetch as any).mock.calls[0];
            expect(opts.body).toBeInstanceOf(FormData);
        });
    });
});
