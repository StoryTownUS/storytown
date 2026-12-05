// @vitest-environment jsdom
/* LOCK (picture-persist-loud, 2026-12-02): a paid Storyboard picture is never lost quietly. Live (Maya 1A, four times):
   the maker made it, the download failed, only the console said so, and the AD could only guess. */
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ put: vi.fn(async (_b: Blob, m: { mediaKey: string }) => m.mediaKey), errors: [] as string[], engine: undefined as unknown }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key' }), getUserApiKey: () => undefined }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/lib/fetchAI', async (orig) => ({ ...(await orig<object>()), recordUsageFromResponse: () => {} }));
vi.mock('@/lib/bin-media', async (orig) => ({ ...(await orig<object>()), putMediaToBin: h.put }));
vi.mock('@/hooks/use-app-toast', () => ({
    appToast: { error: (m: string, d?: string) => { h.errors.push(`${m} ${d ?? ''}`); }, warning: () => {}, info: () => {}, success: () => {} },
}));
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard', useSearchParams: () => new URLSearchParams() }));

import { useVpbGeneration } from '@/hooks/use-vpb-generation';
import { useVideoGeneration } from '@/hooks/vpb-video-generation';
import VpbShotCard from '@/components/vpb/VpbShotCard';
import { useMadePending, keepPending } from '@/components/vpb/made-pending';
import { downloadResult } from '@/lib/ai/comfyui-client';
import { useProjectStore } from '@/stores/project-store';
import { useImageEngine } from '@/stores/image-engine-store';
import { useOutputAspect } from '@/stores/output-aspect-store';

const URL_ = 'https://v3b.fal.media/files/made.png?sig=SECRET';
const net = { down: true as boolean | number, paid: 0, downloads: [] as string[] };
const png = () => new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
/** down = true: nothing answers · a number: that many downloads fail, then it works · false: works */
const fakeFetch = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/studio-bridge') { net.paid++; return new Response(JSON.stringify({ outputUrl: URL_, provider: 'fal-nano-banana', metadata: { model: 'nano-banana-2' } })); }
    if (url === '/api/generate-video') { net.paid++; return new Response(JSON.stringify({ videoUrl: URL_, provider: 'fal-ltx', durationSeconds: 4 })); }
    if (url.includes('fal.media')) {
        net.downloads.push(url);
        if (net.down === true) throw new TypeError('Failed to fetch');
        if (typeof net.down === 'number' && net.down-- > 0) throw new TypeError('Failed to fetch');
        return png();
    }
    return new Response('{}');
};

let root: Root | null = null;
let host: HTMLElement;
let gen: ReturnType<typeof useVpbGeneration>;
let rows: string[];
type S = { shotId: string; subjectDescription: string; action: string; duration: number };
const shot = (id: string) => ({ shotId: id, shotNumber: 1, subjectDescription: 'Maya', action: 'Maya', duration: 3 }) as unknown as S;
function Harness({ ids }: { ids: string[] }) {
    const list = React.useMemo(() => ids.map(shot), [ids]);
    gen = useVpbGeneration({ shotList: list as never, conceptTitle: 't', platform: 'landscape', aspectRatioOverride: '16:9' });
    return null;
}
const show = (ids: string[]) => act(async () => { root!.render(<Harness ids={ids} />); await new Promise((r) => setTimeout(r, 30)); });
const row = (id: string) => useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!;
const cardOf = (id: string) => gen.shotStates.find((s) => s.shotRowId === id)!;
const heard: Array<{ shotId: string; ok: boolean; message?: string }> = [];
const onHeard = (e: Event) => { heard.push((e as CustomEvent).detail); };

beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    Object.assign(URL, { createObjectURL: () => `blob:${Math.random()}`, revokeObjectURL: () => {} });
    const realTimeout = globalThis.setTimeout;
    // the waits between tries, without waiting
    vi.stubGlobal('setTimeout', ((f: () => void, ms?: number) => realTimeout(f, ms === 1000 || ms === 2000 ? 0 : ms)) as typeof setTimeout);
    Object.assign(net, { down: true, paid: 0, downloads: [] });
    h.put.mockClear(); h.put.mockImplementation(async (_b, m) => m.mediaKey); h.errors.length = 0; heard.length = 0;
    useMadePending.setState({ pictures: {}, videos: {} });
    useOutputAspect.getState().setAspect('16:9');
    useImageEngine.getState().setEngine('text-to-image', 'fal-nano-banana|nano-banana-2');
    const st = useProjectStore.getState();
    st.newProject('Maya Test');
    const scene = st.addScene('INT. KITCHEN - DAY');
    rows = [st.addShotRow(scene.id, 'Maya one').id, st.addShotRow(scene.id, 'Maya two').id];
    window.addEventListener('storytown:shot-picture-result', onHeard);
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await show(rows);
});
afterEach(async () => {
    await act(async () => { root?.unmount(); });
    host.remove();
    window.removeEventListener('storytown:shot-picture-result', onHeard);
    vi.unstubAllGlobals();
});

describe('a made picture whose download fails', () => {
    it('fails once, then works: the picture lands, one take, one paid call', async () => {
        net.down = 1;
        await act(async () => { await gen.generateShotImage(0, 'Maya at the sink'); });
        expect(net.paid).toBe(1);
        expect(net.downloads[1]).toContain('/api/proxy-media?url=');          // the second door is our proxy
        expect(row(rows[0]).media?.imageVersions).toHaveLength(1);
        expect(row(rows[0]).media?.imageRef).toBe(row(rows[0]).media?.imageVersions?.[0]);
        expect(JSON.stringify(row(rows[0]).media)).not.toMatch(/blob:|https?:/); // never a link as the saved take
        expect(h.put).toHaveBeenCalledTimes(1);
        expect(cardOf(rows[0]).status).toBe('generated');
        expect(useMadePending.getState().pictures[rows[0]]).toBeUndefined();
        expect(h.errors).toEqual([]);
    });

    it('fails always: card, red Bell and AD say why; no take; kept; Try again never pays again', async () => {
        await act(async () => { await gen.generateShotImage(0, 'Maya at the sink'); });
        const why = "The picture was made but couldn't be downloaded: could not reach v3b.fal.media. Try again downloads it again without making a new one.";
        expect(net.downloads).toHaveLength(6);                                  // 3 rounds × (direct, proxy)
        expect(cardOf(rows[0])).toMatchObject({ status: 'error', error: why, image: null });
        expect(cardOf(rows[0]).imageHistory).toEqual([]);
        expect(h.errors.join('\n')).toContain(why);
        expect(heard).toEqual([{ shotId: rows[0], ok: false, message: why }]);
        expect(row(rows[0]).media?.imageVersions ?? []).toEqual([]);
        expect(h.put).not.toHaveBeenCalled();
        expect(useMadePending.getState().pictures[rows[0]].made.image.url).toBe(URL_);
        expect([why, ...h.errors].join()).not.toContain('SECRET');

        await act(async () => { await gen.generateShotImage(0); });             // Try again, still down
        expect(cardOf(rows[0]).error).toBe(why);
        net.down = false;
        await act(async () => { await gen.generateShotImage(0); });             // Try again, back up
        expect(net.paid).toBe(1);
        expect(row(rows[0]).media?.imageVersions).toHaveLength(1);
        expect(useMadePending.getState().pictures[rows[0]]).toBeUndefined();
    });

    it('Try again after the shot list changed order lands on the same shot (by id)', async () => {
        await act(async () => { await gen.generateShotImage(0, 'Maya at the sink'); });
        const moved = [rows[1], rows[0]];
        await show(moved);
        net.down = false;
        await act(async () => { await gen.generateShotImage(1); });
        expect(net.paid).toBe(1);
        expect(row(rows[0]).media?.imageVersions).toHaveLength(1);
        expect(row(rows[1]).media?.imageVersions ?? []).toEqual([]);
        expect(cardOf(rows[0]).status).toBe('generated');
        expect(cardOf(rows[1]).status).toBe('idle');
    });

    it('a failed SAVE is just as loud, and says saved, not downloaded', async () => {
        net.down = false;
        h.put.mockRejectedValueOnce(new Error('the disk is full'));
        await act(async () => { await gen.generateShotImage(0, 'x'); });
        expect(cardOf(rows[0]).error).toBe("The picture was made but couldn't be saved: the disk is full. Try again saves it again without making a new one.");
        expect(row(rows[0]).media?.imageVersions ?? []).toEqual([]);
    });

    it('the card shows the reason and both buttons, even after the page was left and reopened', async () => {
        const noop = () => {}; const made = vi.fn();
        keepPending('pictures', rows[0], { projectId: 'p', image: { url: URL_, provider: 'x', model: '', promptUsed: '', timestamp: 1 } }, new Error('could not reach x'), false);
        await act(async () => {
            root!.render(<VpbShotCard shot={shot(rows[0]) as never} index={0} state={{ status: 'idle', image: null, error: null, imageHistory: [], activeVersion: -1 } as never}
                shotLabel="1A" cssAspect="16/9" generatingAll={false} hasActiveProvider regenFeedback="" showRegenInput={false} conceptTitle="t"
                onGenerateImage={made} onUpdateStatus={noop} onUpdateFraming={noop} onUpdateAngle={noop} onToggleRegenInput={noop}
                onRegenFeedbackChange={noop} onOpenLightbox={noop} onUpdateShotStates={noop} onDownloadImage={noop} />);
        });
        expect(host.textContent).toContain("The picture was made but couldn't be downloaded: could not reach x.");
        const button = (words: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === words)!;
        await act(async () => { button('Make a new one instead').click(); });
        expect(useMadePending.getState().pictures[rows[0]]).toBeUndefined();     // let go → the next make is a new one
        expect(made).toHaveBeenCalledWith(0);
    });
});

describe('a made clip whose download fails', () => {
    it('is kept, loud, and Try again lands it without a second paid call', async () => {
        let make: (i: number) => Promise<void> = async () => {};
        const state = { shotRowId: rows[0], image: { url: 'data:image/png;base64,AAAA' } };
        const made = { projectId: useProjectStore.getState().project!.id, data: { videoUrl: URL_, provider: 'fal-ltx' }, durationSeconds: 4 };
        keepPending('videos', rows[0], made, new Error('could not reach v3b.fal.media'), false);
        function Clip() {
            make = useVideoGeneration({ shotList: [{ ...shot(rows[0]), id: rows[0] }] as never, platform: 'landscape', isLocal: false, comfyProvider: undefined,
                shotStates: [state] as never, videoStates: [], setVideoStates: () => {}, setGeneratingAllVideos: () => {} }).generateShotVideo;
            return null;
        }
        await act(async () => { root!.render(<Clip />); });
        await act(async () => { await make(0); });
        expect(h.errors.join()).toContain("The clip was made but couldn't be downloaded");
        expect(useMadePending.getState().videos[rows[0]]).toBeDefined();
        net.down = false;
        await act(async () => { await make(0); });
        expect(net.paid).toBe(0);
        expect(row(rows[0]).media?.videoVersions).toHaveLength(1);
        expect(useMadePending.getState().videos[rows[0]]).toBeUndefined();
    });
});

describe('downloadResult', () => {
    it('bare fal.media (no DNS address): the proxy is asked for v3.fal.media', async () => {
        net.down = 1;
        await downloadResult('https://fal.media/files/a/b.png');
        expect(net.downloads[1]).toBe(`/api/proxy-media?url=${encodeURIComponent('https://v3.fal.media/files/a/b.png')}`);
    });
    it('a dead link (404) is said as dead and is not kept', async () => {
        vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
        const err = await downloadResult(URL_).catch((e) => e);
        expect(err).toMatchObject({ gone: true });
        const said = keepPending('pictures', 'r', { projectId: 'p', image: { url: URL_ } as never }, err, false);
        expect(said).toContain('trying again makes a new picture');
        expect(useMadePending.getState().pictures.r).toBeUndefined();
    });
    it('a link with a key never goes through our proxy', async () => {
        await downloadResult('https://v3b.fal.media/x?key=K').catch(() => {});
        expect(net.downloads.some((u) => u.startsWith('/api/'))).toBe(false);
    });
});
