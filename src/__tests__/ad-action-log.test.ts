import { describe, it, expect, beforeEach } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { readADActionLog, noteMoveIntent, __resetADActionLog, actionLine } from '@/lib/assistant-director/ad-action-log';
import { beginADMove, endADMove, undoLastADStep, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { useProjectStore } from '@/stores/project-store';

describe('ACTION RECORD (honesty list #4/#5): every AD action gets a real numbered entry', () => {
    beforeEach(() => { __resetADActionLog(); __resetADSteps(); __resetUndoOrder(); useProjectStore.getState().newProject('Log test'); });
    it('records id, intent, target id, result, verification — and marks a Ctrl+Z as UNDONE', async () => {
        const sceneId = useProjectStore.getState().addScene('INT. HALL - NIGHT').id;
        const a = useProjectStore.getState().addShotRow(sceneId, 'One');
        noteMoveIntent(beginADMove(), 'Delete shot one');
        await executeADTool({ tool: 'deleteStoryboardShot', args: { shotId: a.id } }, { approved: true });
        await executeADTool({ tool: 'flyToTheMoon', args: {} });
        endADMove();
        const [del, bad] = readADActionLog();
        expect(del).toMatchObject({ id: 'A1', intent: 'Delete shot one', tool: 'deleteStoryboardShot', status: 'done', undone: false });
        expect(del.targets.shotId).toBe(a.id);
        expect(del.verification).not.toBeNull();
        expect(bad).toMatchObject({ id: 'A2', status: 'failed', errorKind: 'unsupported' });
        expect(undoLastADStep().ok).toBe(true);
        expect(readADActionLog()[0].undone).toBe(true);
        expect(actionLine(readADActionLog()[0])).toMatch(/UNDONE by Ctrl\+Z/);
    });
    it('the AD can read its own record through the ONE door', async () => {
        await executeADTool({ tool: 'flyToTheMoon', args: {} });
        const out = await executeADTool({ tool: 'readActionLog', args: {} });
        expect(out.status).toBe('done');
        if (out.status === 'done') expect(out.result.message).toMatch(/A1 · flyToTheMoon · FAILED \(unsupported\)/);
    });
});
