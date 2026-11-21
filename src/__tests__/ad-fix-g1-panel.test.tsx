// @vitest-environment jsdom
/* LOCK — AD-FIX G1 KR3-12 (Klotho rerun 3, 2026-11-17): the chat's Story Bible cards never offer Generate for a
   voice-only / mentioned-only person (no face); a person seen in a photo, and everyone on screen, still get it. */
import { describe, it, expect } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, type BibleEntity, type TechLine } from '@/lib/schema';
import { ADBibleCards } from '@/components/assistant-director/ADBibleCards';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ent = (id: string, name: string): BibleEntity =>
    ({ id, type: 'character', name, description: 'x y', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 } as BibleEntity);
const tl = (id: string, kind: TechLine['kind'], text: string, presence: TechLine['presence'], speaker?: string): TechLine =>
    ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence });

describe('KR3-12 — the chat Bible panel', () => {
    it('Voice Over (voice only) and Ezra (mentioned only): no Generate; Conductor and Mara (photo): Generate', async () => {
        const p = createProject('G1 panel');
        const sc = createScene('INT. HALL - NIGHT', 0); sc.id = 'sc1';
        sc.techLines = [
            tl('t1', 'action', 'The conductor raises the baton.', { cond: 'present' }),
            tl('t2', 'dialogue', 'This is KLOTHO', { cond: 'present', vo: 'voice' }, 'vo'),
            tl('t3', 'action', 'A photo of Mara on the stand.', { cond: 'present', mara: 'photo' }),
            tl('t4', 'action', 'Everyone talks about Ezra.', { cond: 'present', ezra: 'named' as never }),
        ];
        p.scenes = [sc];
        p.bibleEntities = [ent('cond', 'Conductor'), ent('vo', 'Voice Over'), ent('mara', 'Mara'), ent('ezra', 'Ezra')];
        useProjectStore.setState({ project: p } as never);
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        await act(async () => { root.render(<ADBibleCards busy={false} onAction={() => {}} />); });
        const card = (name: string) => [...host.querySelectorAll('.ad-card')].find((c) => c.querySelector('.ad-card-name')?.textContent === name)!;
        const hasGenerate = (name: string) => [...card(name).querySelectorAll('button')].some((b) => b.textContent === 'Generate');
        expect(hasGenerate('Conductor')).toBe(true);
        expect(hasGenerate('Mara')).toBe(true);
        expect(hasGenerate('Voice Over')).toBe(false);
        expect(hasGenerate('Ezra')).toBe(false);
        expect(card('Voice Over').textContent).toContain('No picture needed');
        expect(card('Voice Over').textContent).toContain('Voice only — no face');
        expect(card('Ezra').textContent).toContain('Mentioned only — no face');
        act(() => root.unmount());
    });
});
