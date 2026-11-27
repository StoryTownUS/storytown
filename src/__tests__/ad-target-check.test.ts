import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useProjectStore } from '@/stores/project-store';

describe('TARGET CHECK in code (honesty list #9)', () => {
    beforeEach(() => { useProjectStore.getState().newProject('Target test'); });
    it('a delete of a shot that is not there fails BEFORE any ask card', async () => {
        const out = await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: 'sr-gone' } });
        expect(out.status).toBe('error');
        if (out.status === 'error') { expect(out.result.errorKind).toBe('wrong-target'); expect(out.result.message).toMatch(/no storyboard shot with id "sr-gone"/); }
    });
    it('a real shot passes the check', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        const out = await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } });
        expect(out.status).toBe('needs-approval'); // reached the ask card, i.e. the target was real
    });
    it('every mapped tool and param really exists (no stale table)', () => {
        for (const [tool, params] of Object.entries(TARGET_PARAMS)) {
            const def = getADTool(tool);
            expect(def, tool).toBeDefined();
            if (typeof params === 'string') continue; // targets: none + why (ad-lookup-2)
            for (const p of Object.keys(params)) expect(def!.params.some((x) => x.id === p), `${tool}.${p}`).toBe(true);
        }
    });
});
