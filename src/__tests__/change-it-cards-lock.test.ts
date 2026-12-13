// @vitest-environment jsdom
/* CHANGE-IT CARDS (owner GO 2026-12-08, "all of them"): every "Change it" row of a clip menu lands the EXISTING Canvas
   modifier card wired to the clip (engine + words picked on the card, nothing runs until Make it), the your-GPU rows are
   ENGINES inside those cards (never their own rows), a landed card is SHOWN (landCardAndShow: the Canvas comes forward,
   the card is framed + flashed), and NO DEAD ROWS: every video row lands a card, opens its panel / window, or is greyed
   with a plain reason — a failing click is a red toast (the Bell logs it). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { CLIP_TOOLS, CLIP_MENU_TOOLS, RUNS_HINT, cardGpuEngines, gpuToolOfEngine, type ClipTool } from '@/lib/clip-tools';
import { TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { LTX_GPU_TOOLS } from '@/lib/ltx-gpu-tools';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';

const toast = vi.fn();
vi.mock('@/stores/toast-store', () => ({ useToastStore: { getState: () => ({ showToast: toast }) } }));
const red = vi.fn();
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: (...a: unknown[]) => red(...a), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));
const gpuWindow = vi.fn(async () => {});
vi.mock('@/components/vpb/ltx/GpuToolWindow', () => ({ openGpuToolWindow: (a: unknown) => gpuWindow(a) }));
const adder = vi.fn(), modDoor = vi.fn(), landed = vi.fn();
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<object>()),
    getToolCardAdder: () => adder,
    getModifierCardForClip: () => modDoor,
    landCardAndShow: (id: string) => landed(id),
}));

// The first import of the clip menu module is heavy (the whole editor menu tree) — slow under the full parallel run.
vi.setConfig({ testTimeout: 30_000 });
const src = (p: string) => readFileSync(p, 'utf8');
const video = CLIP_MENU_TOOLS.filter((t) => t.on === 'video');
/** Rows whose click the menu itself handles (an ask box / a list that opens in place) — never addToolCardToClip. */
const OWN_PANEL = new Set(['new-take', 'make-it-4k', 'upscale']);
/** SHRINK-ONLY: your-GPU Change-it recipes that run but are NOT a GRID cell yet (the Models page can't show them) —
 *  listed for the owner (Grid section of the 2026-12-08 summary). Adding a cell to the GRID means deleting it here. */
const GPU_ENGINES_NOT_IN_GRID = ['ltx-clean-plate', 'ltx-cross-eyed', 'ltx-day-to-night', 'ltx-inpaint', 'ltx-instant-shave', 'ltx-layout-to-render', 'ltx-relight', 'ltx-water'];

describe('Change it rows land the existing Canvas cards', () => {
    const change = video.filter((t) => t.group === 'Change it');

    it('every Change it row is a card row naming an existing, runnable clip card', () => {
        expect(change.length).toBeGreaterThan(5);
        for (const t of change) {
            expect(t.runs, t.id).toBe('card');
            expect(t.wired, t.id).toBe(true);
            const card = TOOL_BY_KEY[t.modifier!];
            expect(card, `${t.id} → ${t.modifier}`).toBeDefined();
            expect(card.runState, t.id).not.toBe('soon');
            expect(card.cardTypes, t.id).toContain('clip');
            expect(card.inputMedia, t.id).toBe('video');
            expect(card.outputMedia, t.id).toBe('video');
            expect(card.gridJob, `${t.id}: engines come from the GRID`).toBe('video-to-video');
        }
        expect(Object.fromEntries(change.map((t) => [t.id, t.modifier]))).toEqual({
            reimagine: 'performance-reimagine', restyle: 'restyle', 'replace-character': 'replace-char',
            relight: 'relight', 'day-to-night': 'relight', 'remove-replace': 'replace-bg-video',
            'clean-plate': 'edit-video', water: 'vfx', 'layout-to-render': 'restyle',
        });
    });

    it('no "(your GPU)" row in Change it — each is an ENGINE inside its card; its old id still runs', () => {
        expect(change.filter((t) => /\(your GPU\)/i.test(t.name)).map((t) => t.id)).toEqual([]);
        for (const t of CLIP_TOOLS.filter((x) => x.modifier && LTX_GPU_TOOLS[x.id])) {
            const e = cardGpuEngines(t.modifier!).find((g) => g.toolId === t.id);
            expect(e, `${t.id} is an engine of the ${t.modifier} card`).toBeDefined();
            expect(e!.engine).toBe(`comfyui|${LTX_GPU_TOOLS[t.id]!.recipe}`);
            expect(gpuToolOfEngine(e!.engine), 'the card\'s pick runs the same GPU tool').toBe(t.id);
            if (!e!.ready) expect((e!.reason ?? '').length).toBeGreaterThan(10);
        }
        expect(gpuToolOfEngine('fal-kling-o3-edit|kling-o3-edit-pro')).toBeNull();
    });

    it('GRID: the your-GPU engines missing from the GRID are listed (shrink-only), never hidden', () => {
        const missing = CLIP_TOOLS.filter((x) => x.modifier && LTX_GPU_TOOLS[x.id]).map((x) => LTX_GPU_TOOLS[x.id]!.recipe)
            .filter((r) => !gridCellByMenuId(`comfyui|${r}`)).sort();
        expect(missing).toEqual(GPU_ENGINES_NOT_IN_GRID);
    });

    it('a Change it row adds its card through the ONE door, with its words + its own GPU engine, then SHOWS it', async () => {
        const { addToolCardToClip } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        modDoor.mockReset(); landed.mockReset(); red.mockReset();
        modDoor.mockReturnValue({ ok: true, cardId: 'reframe-1', reused: false });
        const dn = CLIP_TOOLS.find((t) => t.id === 'day-to-night')!;
        expect(addToolCardToClip(dn, 'clip-7')).toBe(true);
        expect(modDoor).toHaveBeenCalledWith('relight', 'clip-7', { prompt: dn.preset, preferredProvider: LTX_GPU_TOOLS['day-to-night']!.ready ? 'comfyui|ltx-day-to-night' : undefined });
        expect(landed).toHaveBeenCalledWith('reframe-1');
        expect(gpuWindow).not.toHaveBeenCalled();   // the card is the door now — nothing runs until Make it
        modDoor.mockReturnValue({ ok: false, error: 'This shot isn’t open on the canvas — open Muybridge to add a tool to it.' });
        addToolCardToClip(CLIP_TOOLS.find((t) => t.id === 'restyle')!, 'clip-7');
        expect(red).toHaveBeenCalledTimes(1);
        expect(landed).toHaveBeenCalledTimes(1);
    });
});

describe('NO DEAD ROWS — every video row lands a card, opens its panel, or is greyed with a reason', () => {
    beforeEach(() => { toast.mockReset(); red.mockReset(); adder.mockReset(); modDoor.mockReset(); landed.mockReset(); gpuWindow.mockClear(); });

    it.each(video.map((t) => [t.id, t] as [string, ClipTool]))('%s', async (_id, t) => {
        const { addToolCardToClip, clipRowHint } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        if (!t.wired) {   // greyed (Row disabled={!t.wired}) with plain words
            expect(clipRowHint(t)).toMatch(/not connected yet|not available yet/);
            return;
        }
        // Finish… / Upscale… open their list in place (FinishRows / UpscaleRows — finish-upscale-rows-lock); New Take = the ask box.
        if (OWN_PANEL.has(t.id)) { expect(src('src/components/vpb/ltx/StoryTownMenuItems.tsx')).toMatch(t.id === 'new-take' ? /t\.id === 'new-take'/ : t.id === 'upscale' ? /<UpscaleRows / : /<FinishRows /); return; }
        adder.mockReturnValue({ ok: true, cardId: 'card-1' });
        modDoor.mockReturnValue({ ok: true, cardId: 'card-1', reused: false });
        expect(addToolCardToClip(t, 'clip-1'), `${t.id} must do something`).toBe(true);
        const did = landed.mock.calls.length + gpuWindow.mock.calls.length + red.mock.calls.length + toast.mock.calls.filter((c) => c[1] === 'warning').length;
        expect(did, `${t.id}: a click that does nothing`).toBeGreaterThan(0);
        if (t.modifier || t.card) expect(landed).toHaveBeenCalledWith('card-1');
    });

    it('every menu greys a row that is not connected and catches a failing click loudly', () => {
        for (const f of ['src/components/vpb/ltx/StoryTownMenuItems.tsx', 'src/components/vpb/GraphContextMenu.tsx', 'src/components/vpb/SegmentSettings.tsx']) {
            const s = src(f);
            expect(s, f).toMatch(/!t\.wired/);
            expect(s, f).toMatch(/clipRowFailed\(t\.name/);
        }
    });
});

describe('the Canvas comes forward with the landed card', () => {
    it('landCardAndShow switches the centre view to the Canvas and asks the canvas to frame + flash the card', async () => {
        const real = await vi.importActual<typeof import('@/components/vpb/ltx/muybridge-handle')>('@/components/vpb/ltx/muybridge-handle');
        const { useMuybridgeView } = await import('@/stores/muybridge-view-store');
        useMuybridgeView.getState().setView('preview');
        const seen: string[] = [];
        window.addEventListener('storytown:focus-card', (e) => seen.push(String((e as CustomEvent).detail)));
        real.landCardAndShow('restyle-9');
        await vi.waitFor(() => expect(seen).toEqual(['restyle-9']));
        expect(useMuybridgeView.getState().view).toBe('canvas');
        expect(real.takePendingCardFocus()).toBe('restyle-9');   // a canvas mounting later still takes it
        const g = src('src/components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/'storytown:focus-card'/);
        expect(g).toMatch(/st-card-flash/);
        expect(src('src/components/vpb/muybridge-nodes.css')).toMatch(/\.react-flow__node\.st-card-flash/);
    });

    it('every card door shows its card: the menu rows, the Upscale card door, the AD', () => {
        expect(src('src/components/vpb/ltx/StoryTownMenuItems.tsx').match(/landCardAndShow\(r\.cardId\)/g)?.length).toBe(2);
        expect(src('src/components/vpb/ltx/finish-choices.ts')).toMatch(/landCardAndShow\(added\.cardId\)/);
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/landCardAndShow\(r\.cardId\)/);
    });
});

describe('menu tidy', () => {
    it('no tools header (no model name); every group starts closed (menu-closed-lock); label dots one row; no "LTX key" hover', () => {
        const m = src('src/components/vpb/ltx/StoryTownMenuItems.tsx');
        expect(m).not.toMatch(/MUYBRIDGE TOOLS|Muybridge tools\{video/);
        for (const f of ['src/components/vpb/ltx/StoryTownMenuItems.tsx', 'src/components/vpb/GraphContextMenu.tsx']) {
            expect(src(f), f).toMatch(/useState<string>\(''\)/);
        }
        expect(Object.values(RUNS_HINT).join(' ')).not.toMatch(/LTX key/);
        const dots = src('src/vendor/ltx-editor/frontend/views/editor/ClipContextMenu.tsx');
        expect(dots).toMatch(/flex-nowrap" data-testid="clip-label-dots"/);
    });

    it('the Restyle / Reimagine text pop-ups are gone from the clip menu', () => {
        expect(src('src/components/vpb/ltx/StoryTownMenuItems.tsx')).not.toMatch(/Restyle this shot|Reimagine this shot/);
    });
});

describe('recording holes', () => {
    it('a clip whose file type no browser plays says so on the clip, once in the Bell', async () => {
        const { cantPlayWords, reportUnplayableFootage } = await import('@/components/vpb/ltx/ltx-persist');
        const { useErrorLogStore } = await import('@/stores/error-log-store');
        const mxf = { id: 'a-mxf', type: 'video', path: 'blob:x', prompt: 'A001C003.MXF' } as never;
        expect(cantPlayWords(mxf)).toMatch(/^can't play this file type in the browser \(\.mxf\)/);
        expect(cantPlayWords({ type: 'video', path: '/m/clip.mp4', prompt: 'Imported: clip.mp4' } as never)).toBeNull();
        const before = useErrorLogStore.getState().entries.length;
        expect(reportUnplayableFootage([mxf])).toEqual(['a-mxf']);
        expect(reportUnplayableFootage([mxf])).toEqual([]);   // said once per file
        expect(useErrorLogStore.getState().entries.length).toBe(before + 1);
        expect(src('src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx')).toMatch(/data-cant-play-clip=\{clip\.id\}/);
    });

    it('an XML timeline import writes ONE app-event line; the reader keeps it apart from shot warnings', async () => {
        expect(src('src/vendor/ltx-editor/frontend/components/ImportTimelineModal.tsx')).toMatch(/noteTimelineImport\(\{ format: parsedTimeline\.format, clips: parsedTimeline\.clips\.length/);
        const { appUse } = await import('@/lib/observability/app-events-read');
        const row = { id: '1', user_id: 'o', session_id: 's', ad_session_id: null, ad_turn: null, project_id: null, page: 'muybridge', kind: 'action', name: 'Timeline imported (fcp7xml): 3 clips, 2 of 3 files linked, 1 can\'t play in the browser', part: 'muybridge', level: 'warning', client_at: '2026-12-08T10:00:00Z', error: null, more: null, check: null, imported: 'fcp7xml' };
        const u = appUse([row] as never, { ownerId: 'o', projectNames: new Map(), showWords: () => true });
        expect(u.parts[0]).toMatchObject({ other: 1, shotWarnings: 0 });
    });
});
