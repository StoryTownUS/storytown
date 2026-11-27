/* @vitest-environment jsdom */
/* LOCK — VOICE ERRORS HONEST (owner 2026-11-24, Axon's live voice test, Leo project, Haiku 4.5).
   An EMPTY OpenAI account answers 429 + "insufficient_quota": that is out of credit (never "rate limit", never a retry,
   never "retry once for free"); a plain 429 is still busy. The failed-step line reads "Speak / clone a voice · didn't
   work: <reason>" (no nested "Tool "the "…" step"" quotes, no "retry.."). A director-facing option naming a tool key is
   kept (its label shown), never an empty bullet. */
import { describe, it, expect } from 'vitest';
import { openaiTTSManifest } from '@/lib/studio-bridge/manifests/openai-tts';
import { openaiManifest } from '@/lib/studio-bridge/manifests/openai';
import { classifyFailure, failureNoteLine, NEXT_MOVE } from '@/lib/assistant-director/ad-errors';
import { stepLine, plainToolWords } from '@/lib/assistant-director/ad-loop';
import '@/lib/assistant-director/ad-tools';

const EMPTY = '{"error":{"message":"You exceeded your current quota, please check your plan and billing details.","type":"insufficient_quota","code":"insufficient_quota"}}';
const BUSY = '{"error":{"message":"Rate limit reached for requests","type":"requests","code":"rate_limit_exceeded"}}';

describe('voice-errors-honest lock', () => {
    it.each([['openai-tts', openaiTTSManifest], ['openai (images)', openaiManifest]])('%s: 429 + insufficient_quota = out of credit, not retryable', (_n, m) => {
        const e = m.errorMapper(429, EMPTY);
        expect(e).toMatchObject({ category: 'insufficient_credits', retryable: false,
            userMessage: 'Your OpenAI account has no credit left. Add credit at OpenAI, then try again.' });
        expect(m.errorMapper(429, BUSY)).toMatchObject({ category: 'rate_limited', retryable: true });
    });

    it('out of credit is never "network" — no retry offer, another engine instead', () => {
        const msg = `GPT-4o mini TTS failed: openai-tts: ${openaiTTSManifest.errorMapper(429, EMPTY).userMessage.replace(/\.$/, '')}. StoryTown won't try another engine.`;
        const kind = classifyFailure(msg);
        expect(kind).not.toBe('network');
        const note = failureNoteLine(kind);
        expect(note).toMatch(/never a retry/);
        expect(note).toMatch(/another engine/);
        expect(note).not.toMatch(/may retry/i);
        // a plain busy 429 is still network, and its wording never calls a paid retry free
        expect(classifyFailure('openai-tts: OpenAI rate limit reached. Wait and retry')).toBe('network');
        expect(NEXT_MOVE.network).toMatch(/paid again — never call it free/);
    });

    it('the failed-step line: "Speak / clone a voice · didn\'t work: <reason>" (no nested quotes, no "..")', () => {
        const line = stepLine('generateVoice', { ok: false, message: 'Tool "generateVoice" failed: GPT-4o mini TTS failed: openai-tts: Your OpenAI account has no credit left. Add credit at OpenAI, then try again. StoryTown won\'t try another engine.' });
        // voice-fail-reply (owner 2026-11-24): the engine's own words once — no "<engine> failed: openai-tts:" repeats.
        expect(line).toBe("Speak / clone a voice · didn't work: Your OpenAI account has no credit left. Add credit at OpenAI, then try again.");
        expect(line).not.toMatch(/Tool "|" step|\.\./);
    });

    it('the live reply keeps its second option (tool key → its label), never an empty bullet', () => {
        const reply = 'You can either:\n• Add it to the screenplay (I can write it into a scene), or\n• Use generateVoice to make a loose voice clip in Coral\nWhich would you prefer?';
        const shown = plainToolWords(reply);
        expect(shown).toBe('You can either:\n• Add it to the screenplay (I can write it into a scene), or\n• Use the "Speak / clone a voice" step to make a loose voice clip in Coral\nWhich would you prefer?');
        expect(plainToolWords('Or I can use generateVoice to make it a loose clip.')).toBe('Or I can use the "Speak / clone a voice" step to make it a loose clip.');
        // the AD-only instruction is still dropped (FIX R1)
        expect(plainToolWords('Kling 4.0 is ready. Use listVideoEngines to see the full list.')).toBe('Kling 4.0 is ready.');
    });
});
