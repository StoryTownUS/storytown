// X-Ray job 5: the markers reach the existing bus in order in development, and do nothing otherwise.
//   npx vitest run --config xray/vitest.config.mts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { subscribePipeline, type PipelineEvent } from '@/lib/pipeline-bus';
import { xrayDone, xrayStep } from './track';

const ENV = process.env.NODE_ENV;
afterEach(() => { vi.unstubAllEnvs(); });
const settle = () => new Promise((r) => setTimeout(r, 50));

describe('xray markers', () => {
    it('in development: start/done events, tagged with the system id, in call order', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        const seen: PipelineEvent[] = [];
        const off = subscribePipeline((e) => seen.push(e));
        xrayStep('assistant-director', 'Message reached the AD', { chars: 12 });
        xrayStep('ai-hub', 'Provider chosen', { capability: 'llm', provider: 'openai-chat' });
        xrayDone('ai-hub', 'Model replied', { provider: 'openai-chat', ms: 840 });
        await settle();
        off();
        expect(seen.map((e) => `${e.type} ${e.nodeId} ${e.nodeName}`)).toEqual([
            'node:start assistant-director Message reached the AD',
            'node:start ai-hub Provider chosen',
            'node:done ai-hub Model replied',
        ]);
        expect(seen[0].input).toEqual({ chars: 12 });
        expect(seen[2].output).toEqual({ provider: 'openai-chat', ms: 840 });
    });

    it('in production (and tests): nothing is emitted', async () => {
        vi.stubEnv('NODE_ENV', 'production');
        const seen: PipelineEvent[] = [];
        const off = subscribePipeline((e) => seen.push(e));
        xrayStep('ai-hub', 'Provider chosen');
        xrayDone('ai-hub', 'Model replied');
        await settle();
        off();
        expect(seen).toEqual([]);
        expect(ENV).not.toBe('development');
    });
});
