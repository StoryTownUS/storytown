// Owner 2026-11-20: Caption all wrote made-up captions — a 12 MB training clip (a ~16M-char data: URL) blew the regex
// in toGeminiParts, so Gemini got the words only. A big clip must reach Gemini as inline_data, whole.
import { describe, it, expect } from 'vitest';
import { googleLLMManifest } from '@/lib/studio-bridge/manifests/google-llm';

describe('google-llm: big media reaches Gemini', () => {
  it('a 16M-char video data URL becomes one inline_data part, untouched', () => {
    const data = 'A'.repeat(16_000_000);
    const out = googleLLMManifest.requestTransformer({ type: 'llm', capability: 'llm-chat', prompt: 'P', system: '', model: 'gemini-3.5-flash',
      messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: `data:video/mp4;base64,${data}` } }, { type: 'text', text: 'INSTR' }] }] } as never);
    const parts = (out.body as { contents: { parts: Record<string, { mime_type?: string; data?: string }>[] }[] }).contents[0].parts;
    expect(parts).toHaveLength(2);
    expect(parts[0].inline_data?.mime_type).toBe('video/mp4');
    expect(parts[0].inline_data?.data?.length).toBe(16_000_000);
    expect((parts[1] as unknown as { text: string }).text).toBe('INSTR');
  });
});
