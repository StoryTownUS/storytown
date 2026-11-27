import { describe, it, expect } from 'vitest';
import { rankModels } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';

// The AD's engine list must SEE the MiniMax H3 Max Recast + Lip Sync rows (merged from bridge/h3max-recast-lipsync).
describe('engine list sees MiniMax H3 Max Recast + Lip Sync', () => {
    it('lipsync lists MiniMax H3 Max Lip Sync on a fal key', () => {
        const rows = rankModels(CAPABILITY_MAP, 'lipsync', new Set(['fal']) as never, 10) as unknown as { model?: { name: string }; name?: string }[];
        expect(JSON.stringify(rows)).toContain('MiniMax H3 Max Lip Sync');
    });
    it('video-to-video lists MiniMax H3 Max Recast on a fal key', () => {
        const rows = rankModels(CAPABILITY_MAP, 'video-to-video', new Set(['fal']) as never, 10);
        expect(JSON.stringify(rows)).toContain('MiniMax H3 Max Recast');
    });
});

import { readFileSync } from 'node:fs';
describe('engine list names every ready engine', () => {
    it('the Ready: line is never capped (a cap hid Recast and the AD guessed)', () => {
        const src = readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8');
        expect(src).toContain("${ready.map(line).join('\\n')}");
        expect(src).not.toContain('Ready: ${ready.slice(');
    });
});
