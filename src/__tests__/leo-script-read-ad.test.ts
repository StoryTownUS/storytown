/* LOCK (owner 2026-11-23, leo-script-read): "read the screenplay again… use the red button in Coverage" → the AD ran
   readScene + rebuildShotList, never readScriptAgain, and didn't say so. Those words name readScriptAgain; a turn that
   ends without it is sent back once, then the app says "I didn't run …". */
import { describe, it, expect } from 'vitest';
import { namedActionNotRun, didntRunLine } from '@/lib/assistant-director/ad-loop';
import { readScriptAgain } from '@/lib/assistant-director/ad-script-tools';

describe('leo-script-read — the named action is readScriptAgain, and not running it is said', () => {
    const asks = [
        'Read the screenplay again and use the red button in Coverage',
        'please read the script again',
        'Re-read the whole screenplay',
        'Use the red button',
        'refresh the characters from the script',
    ];
    it('the director\'s words map to readScriptAgain', () => {
        for (const a of asks) expect(namedActionNotRun(a, [{ tool: 'readScene' }, { tool: 'rebuildShotList' }]), a).toBe('readScriptAgain');
        for (const a of asks) expect(namedActionNotRun(a, [{ tool: 'readScriptAgain' }]), a).toBeNull();
        expect(namedActionNotRun('Read scene 2 to me', [])).toBeNull();
        expect(namedActionNotRun('Re-read this scene', [])).toBeNull();
    });
    it('the tool says it is the red button; the app line names it', () => {
        expect(readScriptAgain.description).toMatch(/red button/);
        expect(readScriptAgain.description).toMatch(/refresh the characters/);
        expect(didntRunLine('readScriptAgain')).toBe(`I didn't run "${readScriptAgain.label}".`);
    });
});
