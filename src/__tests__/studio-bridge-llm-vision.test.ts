/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — LLM Vision Mapping Tests

   Verifies that anthropic-llm.ts and google-llm.ts carry image parts
   through to the wire (instead of JSON.stringify-ing them away), and
   that plain string content is left unchanged. Unblocks the AD's
   continuity check from needing to call providers directly.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { anthropicLLMManifest } from '@/lib/studio-bridge/manifests/anthropic-llm';
import { googleLLMManifest } from '@/lib/studio-bridge/manifests/google-llm';
import { openaiLLMManifest } from '@/lib/studio-bridge/manifests/openai-llm';
import type { LLMGenerationRequest } from '@/lib/studio-bridge/types';

const TINY_PNG_B64 = 'iVBORw0KGgo='; // not a real decodable PNG, just a stand-in payload

function visionRequest(content: unknown): LLMGenerationRequest {
    return {
        type: 'llm',
        capability: 'llm-vision',
        messages: [{ role: 'user', content }],
    };
}

describe('anthropic-llm — vision content mapping', () => {
    it('declares llm-vision capability', () => {
        expect(anthropicLLMManifest.capabilities).toContain('llm-vision');
    });

    it('adds an ephemeral cache_control breakpoint on plain string content (t_73bf5ade: last-message caching)', () => {
        const req = visionRequest('Hello, Claude');
        const transformed = anthropicLLMManifest.requestTransformer(req);
        const body = transformed.body as { messages: Array<{ content: unknown }> };
        expect(body.messages[0].content).toEqual([
            { type: 'text', text: 'Hello, Claude', cache_control: { type: 'ephemeral' } },
        ]);
    });

    it('maps OpenAI-style text + image_url parts into Anthropic blocks, with cache_control on the last block (t_73bf5ade)', () => {
        const req = visionRequest([
            { type: 'text', text: 'What is in this image?' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${TINY_PNG_B64}` } },
        ]);
        const transformed = anthropicLLMManifest.requestTransformer(req);
        const body = transformed.body as { messages: Array<{ content: Array<Record<string, unknown>> }> };
        const blocks = body.messages[0].content;

        expect(blocks).toEqual([
            { type: 'text', text: 'What is in this image?' },
            {
                type: 'image',
                source: { type: 'base64', media_type: 'image/png', data: TINY_PNG_B64 },
                cache_control: { type: 'ephemeral' },
            },
        ]);
    });

    it('drops non-data-URL image_url parts instead of crashing or silently stringifying (last remaining block still gets cache_control)', () => {
        const req = visionRequest([
            { type: 'text', text: 'Describe it' },
            { type: 'image_url', image_url: { url: 'https://example.com/pic.png' } },
        ]);
        const transformed = anthropicLLMManifest.requestTransformer(req);
        const body = transformed.body as { messages: Array<{ content: Array<Record<string, unknown>> }> };
        const blocks = body.messages[0].content;

        expect(blocks).toEqual([
            { type: 'text', text: 'Describe it', cache_control: { type: 'ephemeral' } },
        ]);
    });
});

describe('google-llm — vision content mapping', () => {
    it('declares llm-vision capability', () => {
        expect(googleLLMManifest.capabilities).toContain('llm-vision');
    });

    it('leaves plain string content unchanged (wrapped in a single text part)', () => {
        const req = visionRequest('Hello, Gemini');
        const transformed = googleLLMManifest.requestTransformer(req);
        const body = transformed.body as { contents: Array<{ parts: Array<Record<string, unknown>> }> };
        expect(body.contents[0].parts).toEqual([{ text: 'Hello, Gemini' }]);
    });

    it('maps OpenAI-style text + image_url parts into Gemini inline_data parts', () => {
        const req = visionRequest([
            { type: 'text', text: 'What is in this image?' },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${TINY_PNG_B64}` } },
        ]);
        const transformed = googleLLMManifest.requestTransformer(req);
        const body = transformed.body as { contents: Array<{ parts: Array<Record<string, unknown>> }> };
        const parts = body.contents[0].parts;

        expect(parts).toEqual([
            { text: 'What is in this image?' },
            { inline_data: { mime_type: 'image/jpeg', data: TINY_PNG_B64 } },
        ]);
    });

    it('drops non-data-URL image_url parts instead of crashing or silently stringifying', () => {
        const req = visionRequest([
            { type: 'text', text: 'Describe it' },
            { type: 'image_url', image_url: { url: 'https://example.com/pic.png' } },
        ]);
        const transformed = googleLLMManifest.requestTransformer(req);
        const body = transformed.body as { contents: Array<{ parts: Array<Record<string, unknown>> }> };
        const parts = body.contents[0].parts;

        expect(parts).toEqual([{ text: 'Describe it' }]);
    });
});

describe('openai-llm — vision content mapping', () => {
    it('declares llm-vision capability', () => {
        expect(openaiLLMManifest.capabilities).toContain('llm-vision');
    });

    it('leaves plain string content unchanged', () => {
        const req = visionRequest('Hello, GPT');
        const transformed = openaiLLMManifest.requestTransformer(req);
        const body = transformed.body as { messages: Array<{ content: unknown }> };
        expect(body.messages[0].content).toBe('Hello, GPT');
    });

    it('passes OpenAI-style text + image_url content parts through to the request body intact', () => {
        const contentParts = [
            { type: 'text', text: 'What is in this image?' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${TINY_PNG_B64}` } },
        ];
        const req = visionRequest(contentParts);
        const transformed = openaiLLMManifest.requestTransformer(req);
        const body = transformed.body as { messages: Array<{ content: unknown }> };

        // OpenAI's wire format IS the image_url shape — no transformation needed,
        // the array must reach the request body byte-for-byte.
        expect(body.messages[0].content).toEqual(contentParts);
    });
});
