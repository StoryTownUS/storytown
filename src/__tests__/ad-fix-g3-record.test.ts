/* LOCK — AD-FIX G3 KR3-11 (Klotho rerun 3, 2026-11-17): the background script read's Bible fill is logged as the SYSTEM
   (`system-edit`, actor "script read"), never a director-edit; `madeBy` never borrows another project's / session's
   maker (script-made ids such as 'auto-voice-over' repeat across projects), and opening a project "makes" nothing. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useProjectStore } from '@/stores/project-store';
import type { ADRecordEvent } from '@/lib/assistant-director/ad-recorder';

const sent: ADRecordEvent[] = [];
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => mem.clear(),
});
if (typeof window === 'undefined') vi.stubGlobal('window', { addEventListener: () => {} });

beforeEach(() => {
    sent.length = 0;
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes('status=1')) return new Response(JSON.stringify({ recording: true }), { status: 200 });
        const body = JSON.parse(String(init?.body ?? '{}')) as { events: ADRecordEvent[] };
        sent.push(...body.events);
        return new Response(JSON.stringify({ ok: true, stored: body.events.length }), { status: 200 });
    }));
});
afterEach(async () => {
    (await import('@/lib/assistant-director/ad-record-host')).uninstallADRecordHost();
    (await import('@/lib/assistant-director/ad-recorder')).resetADRecorder();
    vi.restoreAllMocks();
});

const addEntity = (id: string, name: string) => useProjectStore.setState((s) => ({
    project: { ...s.project!, bibleEntities: [...(s.project!.bibleEntities ?? []), { id, name, type: 'character', profile: { text: 'a voice', source: 'auto' } } as never] },
}));

describe('KR3-11 — the AD record', () => {
    it("the script read's Bible fill is a system-edit (actor \"script read\"), never a director-edit", async () => {
        useProjectStore.getState().newProject('Read fill');
        const host = await import('@/lib/assistant-director/ad-record-host');
        const { asSystemWork } = await import('@/lib/assistant-director/ad-recorder');
        expect(await host.installADRecordHost()).toBe(true);
        await executeADTool({ tool: 'addBibleCards', args: { cards: { characters: [{ name: 'Coo', looks: 'a grey pigeon' }] } } });
        const coo = useProjectStore.getState().project!.bibleEntities.find((e) => e.name === 'Coo')!;
        asSystemWork('script read', () => useProjectStore.getState().updateBibleEntity(coo.id, { profile: { text: 'a pigeon, filled by the read', source: 'auto' } } as never));
        await host.flushADRecordHostForTest();
        expect(sent.filter((e) => e.kind === 'director-edit')).toHaveLength(0);
        expect(sent.find((e) => e.kind === 'system-edit')?.payload).toMatchObject({ actor: 'script read', item: coo.id, change: 'edited' });
    });

    it("the same id in another project never borrows that project's maker; opening a project makes nothing", async () => {
        const host = await import('@/lib/assistant-director/ad-record-host');
        const rec = await import('@/lib/assistant-director/ad-recorder');
        useProjectStore.getState().newProject('Old project');
        expect(await host.installADRecordHost()).toBe(true);
        // another session (old project) recorded 'auto-voice-over' as made by openProject
        rec.recordAD('tool-step', { tool: 'openProject', made: { shots: [], bible: ['auto-voice-over'] } });
        // opening a project: the snapshot before is the OLD project → nothing counts as made
        const before = rec.snapshotItems();
        useProjectStore.getState().newProject('Klotho Rerun 3');
        addEntity('auto-voice-over', 'Voice Over');
        expect(rec.madeSince(before)).toEqual({ shots: [], bible: [] });
        // the director (or anything) changes this project's 'auto-voice-over' → not an AD-made item here: no director-edit
        useProjectStore.getState().updateBibleEntity('auto-voice-over', { profile: { text: 'a calm voice', source: 'user' } } as never);
        await host.flushADRecordHostForTest();
        expect(sent.filter((e) => e.kind === 'director-edit')).toHaveLength(0);
    });
});
