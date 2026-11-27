/* The director's later edits to AD-made items are linked by id; the AD's own changes are not counted. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useProjectStore } from '@/stores/project-store';
import type { ADRecordEvent } from '@/lib/assistant-director/ad-recorder';

const sent: ADRecordEvent[] = [];

// The test runner has no browser: a small in-memory localStorage + window stand-in.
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
    const host = await import('@/lib/assistant-director/ad-record-host');
    host.uninstallADRecordHost();
    const rec = await import('@/lib/assistant-director/ad-recorder');
    rec.resetADRecorder();
    vi.restoreAllMocks();
});

describe('AD record host', () => {
    it('only switches on when the server says this account is recorded', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ recording: false }), { status: 200 })));
        const host = await import('@/lib/assistant-director/ad-record-host');
        expect(await host.installADRecordHost()).toBe(false);
        const { isADRecording } = await import('@/lib/assistant-director/ad-recorder');
        expect(isADRecording()).toBe(false);
    });

    it('links a later hand edit (and a delete) to the card the AD made — and ignores the AD\'s own edits', async () => {
        useProjectStore.getState().newProject('Edit link');
        const host = await import('@/lib/assistant-director/ad-record-host');
        expect(await host.installADRecordHost()).toBe(true);

        await executeADTool({ tool: 'addBibleCards', args: { cards: { characters: [{ name: 'Coo', looks: 'a grey pigeon' }] } } });
        const coo = useProjectStore.getState().project!.bibleEntities.find((e) => e.name === 'Coo')!;

        // The AD changes its own card again (through the door) → not the director's edit.
        await executeADTool({ tool: 'addBibleCards', args: { cards: { characters: [{ name: 'Coo', wardrobe: 'tiny trench coat' }] } } });

        // The director rewrites the look by hand → a director-edit, linked to the AD step that made it.
        useProjectStore.getState().updateBibleEntity(coo.id, { profile: { text: 'a scruffy city pigeon, one bent feather', source: 'user' } });
        // …then deletes it.
        useProjectStore.getState().deleteBibleEntity(coo.id);

        await host.flushADRecordHostForTest();
        const edits = sent.filter((e) => e.kind === 'director-edit');
        expect(edits).toHaveLength(2);
        expect(edits[0].payload).toMatchObject({
            item: coo.id, itemKind: 'bible', change: 'edited',
            fields: { look: { from: 'a grey pigeon', to: 'a scruffy city pigeon, one bent feather' } }, // One Story Bible: the entry's look
            madeBy: { kind: 'bible', tool: 'addBibleCards' },
        });
        expect(edits[1].payload).toMatchObject({ item: coo.id, change: 'deleted' });
        // Every event is numbered without gaps.
        const seqs = sent.map((e) => e.seq);
        expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    });

    it('keeps events when the cloud refuses, and says so loudly after repeated failures', async () => {
        useProjectStore.getState().newProject('Offline');
        const host = await import('@/lib/assistant-director/ad-record-host');
        expect(await host.installADRecordHost()).toBe(true);
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, error: 'The AD record table is not set up' }), { status: 500 })));
        const toast = await import('@/hooks/use-app-toast');
        const err = vi.spyOn(toast.appToast, 'error');
        const { recordAD } = await import('@/lib/assistant-director/ad-recorder');
        recordAD('director-message', { text: 'hello' });
        for (let i = 0; i < 4; i++) await host.flushADRecordHostForTest();
        await new Promise((r) => setTimeout(r, 30)); // the notice loads the toast module first
        expect(err).toHaveBeenCalledTimes(1);
        expect(String(err.mock.calls[0][1])).toMatch(/waiting to be saved.*not set up/);
        expect(JSON.parse(localStorage.getItem('storytown-ad-record-queue') || '[]').length).toBeGreaterThan(0);
    });
});
