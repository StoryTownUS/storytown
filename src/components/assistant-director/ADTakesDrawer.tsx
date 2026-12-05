'use client';
/* ═══════════════════════════════════════════════════════════════
   The AD chat's media drawer = the BIN's own assets this chat MADE or USED (pictures, video, sound) — owner DECIDED
   2026-11-14, REDESIGNED 2026-11-15 (job ad-drawer-4): not a list, not a side panel, not a Bell look.
   A second VIEW of the Bin's own data (project.binAssets by id; view state = stores/ad-drawer-store), read from the
   chat's own records (lib/assistant-director/ad-chat-media).
   - ToDrawer: wraps a result in the chat. It stays STAY_MS ("It was made"; held while pointed at / focused / making),
     then slides toward the TAB (its real spot, bottom right by the typing box) while fading (SLIDE_MS, ease-out) and
     leaves ONE line "Video · take 2 → drawer" whose click = showDrawer(true, id). Reduced motion: a quick fade.
   - ADTakesDrawer: TUCKED = a narrow tab on the right edge, at the BOTTOM just above the typing box, as tall as a result
     card (--ad-card-h), with a tiny count. A soft glow once when something lands, a breathing dot while making, red only
     for an unseen failed take AND something in it (0 = the faint tab, never red). Hover / click → it grows LEFT into ONE
     result-card-sized area in that bottom spot: the newest asset as its full card (the SAME MakeResultCard, else the
     asset's real frame + plain name), ‹ › (or ← →) to step through this chat's others, one small "Full Bin" link. Mouse
     leaves / Esc / a click on the chat → tucked. Right-click the card = the Bin's own BinContextMenu + handlers.
     ad-drawer-5: EVERY asset has its action row (Remake · Put in / Remove from timeline · See on canvas; greyed + the
     reason on hover when it can't); the picture is a still frame (never the browser's video controls) whose click opens
     the Bin's own viewer by id; the name says the maker once (the full engine line on hover).
   No prices here.
   ═══════════════════════════════════════════════════════════════ */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useADDrawer, useMoved, useSeenFailures, livePlaceOfKey, showDrawer, liveChatMedia, liveChatBinIds, loadDrawerTools, drawerAssets, STAY_MS, SLIDE_MS } from '@/stores/ad-drawer-store';
import { chatJobIds, drawerRowName } from '@/lib/assistant-director/ad-chat-media';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { useSegments } from '@/stores/segment-store';
import { useMakeBox, resultsOfProject } from '@/stores/make-box-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useJobStatus } from '@/stores/job-status-store';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useBinAssets, useBinFolders, binAssetKind, knownStillSize } from '@/lib/bin-store';
import { getCachedMimeType, resolveMediaUrl, resolveMediaUrls, resolveThumbUrl } from '@/lib/media-url-cache';
import { useToastStore } from '@/stores/toast-store';
import { openBinQuickLook } from '@/components/vpb/bin-quicklook-handle';
import BinContextMenu from '@/components/vpb/BinContextMenu';
import BinInfoPanel from '@/components/vpb/BinInfoPanel';
import { useBinItemActions, sendBinAssetToCanvas, openBinSet } from '@/components/vpb/use-bin-item-actions';
import type { BinAsset } from '@/lib/schema';
import type { MakeResult } from '@/lib/make-box/make-run';
import { MakeResultCard, AssetActions, ViewerThumb, shotOfKey } from './MakeBox';
import { LtxToolsButton } from '@/components/vpb/ltx/LtxToolsButton';
import { LoadingLine } from '@/components/ui/loading-line';
import { useProjectStillLoading } from '@/hooks/use-project-hydration';

/** Reduced motion: the card only fades, quickly. */
const FADE_MS = 150;
/** The tab's one soft glow when something lands. */
const GLOW_MS = 1400;
const KIND_WORD = { still: 'Picture', video: 'Video', audio: 'Sound' } as const;
const loud = (e: unknown) => useToastStore.getState().showToast(e instanceof Error ? e.message : String(e), 'error');

/** From a chat card's centre to the tab's centre (screen px): where the slide aims. null = no tab on screen. */
export function aimAtTab(el: Element | null): { x: number; y: number } | null {
    const tab = document.querySelector('[data-testid="ad-drawer-tab"]');
    if (!el || !tab) return null;
    const a = el.getBoundingClientRect(), b = tab.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2 - (a.left + a.width / 2)), y: Math.round(b.top + b.height / 2 - (a.top + a.height / 2)) };
}

/** Pure: how long a chat result still stays before it slides (ms). `since` = when it landed; none = the full stay. */
export function stayLeft(since: number | undefined, now: number): number {
    return since ? Math.max(0, STAY_MS - (now - since)) : STAY_MS;
}

/** A chat result that moves into the drawer after its delay. `binId` = the Bin item it is (null → stays: nowhere to go). */
export function ToDrawer({ chatId, label, binId, hold, since, children }: { chatId: string; label: string; binId: string | null; hold?: boolean;
    /** When the result landed (ms): its stay counts from then, so one that landed while the AD window was closed (an AD
     *  tool's take, landing minutes later) is already in the drawer when the window opens — never stuck in the chat. */
    since?: number; children: React.ReactNode }) {
    const moved = useMoved(chatId);
    const reduced = useReducedMotion();
    const [inUse, setInUse] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
    const stay = hold || inUse || !binId;
    // While the full card shows here, the tab does not count it yet (it "drops in" when it moves).
    useEffect(() => {
        if (moved || !binId) return;
        useADDrawer.getState().showing(binId, true);
        return () => useADDrawer.getState().showing(binId, false);
    }, [moved, binId]);
    useEffect(() => {
        if (moved || stay) { setLeaving(false); return; }
        const move = () => useADDrawer.getState().move(chatId);
        let t2: ReturnType<typeof setTimeout> | undefined;
        const left = stayLeft(since, Date.now());
        if (left === 0 && since) { move(); return; } // its stay ran out while the window was closed: straight to the drawer
        const t = setTimeout(() => { setAim(aimAtTab(wrapRef.current)); setLeaving(true); t2 = setTimeout(move, reduced ? FADE_MS : SLIDE_MS); }, left);
        return () => { clearTimeout(t); if (t2) clearTimeout(t2); };
    }, [moved, stay, reduced, chatId, since]);
    if (moved) {
        return (
            <button type="button" className="ad-to-drawer" data-testid="ad-to-drawer" data-bin-id={binId ?? ''}
                onClick={() => { try { showDrawer(true, binId); } catch (e) { loud(e); } }}>
                {label} → drawer
            </button>
        );
    }
    return (
        <div ref={wrapRef} className={`ad-to-drawer-wrap${leaving ? ' is-leaving' : ''}`} data-testid="ad-chat-result" data-chat-id={chatId}
            style={{ ['--ad-slide-ms' as string]: `${reduced ? FADE_MS : SLIDE_MS}ms`, ...(aim ? { ['--ad-to-x' as string]: `${aim.x}px`, ['--ad-to-y' as string]: `${aim.y}px` } : {}) }}
            onPointerEnter={() => setInUse(true)} onPointerLeave={() => setInUse(false)}
            onFocus={() => setInUse(true)} onBlur={() => setInUse(false)}>
            {children}
        </div>
    );
}

/** The newest Make result behind a Bin item (by vault key). */
const resultOf = (results: readonly MakeResult[], a: BinAsset) => results.findLast((r) => r.mediaKey === a.mediaKey);

/** What the file itself says (read from its own metadata as the frame loads). */
interface Meta { seconds?: number; w?: number; h?: number }

/** The asset's REAL frame from the vault (by its key): video = the video, sound = a player, picture = itself.
 *  The vault has no file for it → said plainly ("Picture not found in the Bin"), never an empty grey box. */
function Frame({ a, onMeta }: { a: BinAsset; onMeta: (m: Meta) => void }) {
    const [url, setUrl] = useState<string | null | undefined>(undefined); // undefined = still loading
    useEffect(() => {
        let live = true;
        setUrl(undefined);
        (a.type === 'set3d' ? resolveThumbUrl : resolveMediaUrl)(a.mediaKey).then((u) => { if (live) setUrl(u); }, (e) => { if (live) setUrl(null); loud(e); });
        return () => { live = false; };
    }, [a.mediaKey]);
    const kind = binAssetKind(a, getCachedMimeType);
    const read = (e: React.SyntheticEvent<HTMLVideoElement | HTMLAudioElement>) => {
        const el = e.currentTarget;
        onMeta({ seconds: Number.isFinite(el.duration) ? el.duration : undefined, ...('videoWidth' in el && el.videoWidth ? { w: el.videoWidth, h: el.videoHeight } : {}) });
    };
    if (url === undefined) return <div className="ad-dt__frame is-empty"><LoadingLine /></div>;
    if (url === null) return <div className="ad-dt__frame is-empty" role="alert" data-testid="ad-drawer-missing">{KIND_WORD[kind]} not found in the Bin</div>;
    // ad-drawer-5: a still frame / muted poster, never the browser's own controls (no ⋮ menu); the click = the Bin's viewer.
    return (
        <ViewerThumb binId={a.id} play={kind !== 'still'} onOpen={a.type === 'set3d' ? () => openBinSet(a) : undefined}>
            {kind === 'audio' ? <span className="ad-dt__frame is-sound"><span className="ad-dt__glyph">♪</span><audio src={url} preload="metadata" onLoadedMetadata={read} /></span>
                : kind === 'video' ? <video className="ad-dt__frame" src={url} muted preload="metadata" playsInline onLoadedMetadata={read} />
                // eslint-disable-next-line @next/next/no-img-element
                : <img className="ad-dt__frame" src={url} alt="" />}
        </ViewerThumb>
    );
}

/** "Video · 5.0 s · 1280×704": the kind + the length / size the file says (a Make result's measured line until then). */
function rowFacts(a: BinAsset, r: MakeResult | undefined, m: Meta): string {
    const kind = KIND_WORD[binAssetKind(a, getCachedMimeType)];
    const still = knownStillSize(a);
    const size = m.w ? `${m.w}×${m.h}` : still ? `${still.width}×${still.height}` : '';
    const len = m.seconds != null ? `${m.seconds.toFixed(1)} s` : '';
    return [kind, ...(len || size ? [len, size] : [r?.measured ?? ''])].filter(Boolean).join(' · ');
}

/** The asset's plain name: the shot's card name + what made it + the take (lib drawerRowName). */
function rowName(a: BinAsset, r: MakeResult | undefined, shots: Parameters<typeof shotName>[1]): { name: string; full: string } {
    const place = r?.shotId ? { shotId: r.shotId, take: r.take } : livePlaceOfKey(a.mediaKey);
    const shot = place ? shotName(place.shotId, shots) : null;
    const p = { label: a.label, kind: r ? (r.mode === 'video' ? 'Video' : 'Picture') : KIND_WORD[binAssetKind(a, getCachedMimeType)],
        shot: shot === 'a shot' ? null : shot, take: place?.take ?? r?.take, fromBox: !!r };
    // The maker said once; the full engine line on hover (a Make take: its engine).
    return { name: drawerRowName(p), full: r?.engine ? `${drawerRowName(p)} — ${r.engine}` : drawerRowName({ ...p, whole: true }) };
}

/** "LTX tools ▾" on a video asset that is not a Make box take (a GPU / AD-tool take): its clip + take by the vault key
 *  (shotOfKey, the same finder AssetActions uses); not on a shot's clip = the button's rows say so. */
function AssetLtxTools({ a }: { a: BinAsset }) {
    const at = shotOfKey(a.mediaKey);
    return <LtxToolsButton clipId={at?.seg.clipId} take={at?.take} />;
}

/** ONE asset as its full card: a Make box take = the SAME MakeResultCard (Keep · Retake · Remove · See on canvas);
 *  anything else = its real frame + plain name + facts + AssetActions (Remake · timeline · See on canvas). The picture's
 *  click / a double-click = the Bin's viewer (Quick Look); right-click = the Bin's menu. */
function DrawerCard({ a, r, name, full, onMenu }: { a: BinAsset; r: MakeResult | undefined; name: string; full: string; onMenu: (a: BinAsset, x: number, y: number) => void }) {
    const [meta, setMeta] = useState<Meta>({});
    return (
        <div data-testid="ad-drawer-item" data-bin-id={a.id} className="ad-dt__card" title={`${name} — double-click to see it full size, right-click for the Bin's menu`}
            onDoubleClick={() => { if (a.type === 'set3d') { openBinSet(a); return; } try { openBinQuickLook(a.id); } catch (e) { loud(e); } }}
            onContextMenu={(e) => { e.preventDefault(); onMenu(a, e.clientX, e.clientY); }}>
            <div className="ad-dt__name" title={full}>{name}</div>
            {r ? <MakeResultCard r={r} inDrawer /> : (
                <div className="mk-result ad-dt__asset">
                    <Frame a={a} onMeta={setMeta} />
                    <div className="mk-result__body"><div className="ad-dt__facts">{rowFacts(a, r, meta)}</div><AssetActions a={a} />{binAssetKind(a, getCachedMimeType) === 'video' && <AssetLtxTools a={a} />}</div>
                </div>
            )}
        </div>
    );
}

/** Mouse out of the open drawer → it tucks after this; moving back in cancels (drawer-6: 250 → 600 ms, owner "too touchy").
 *  The card also has a 12 px invisible reach (`.ad-dt__reach` padding) that counts as inside. */
export const LEAVE_MS = 600;

/** drawer-6: a menu / popover / confirm opened from the drawer is up → it holds the drawer open (its portal sits outside
 *  the root, and a modal Radix menu turns pointer events off on <body>, which fires our pointerleave). Inside the root:
 *  any open trigger (Radix sets aria-expanded) but the tab itself; anywhere: the app's ask box (askConfirm). */
export function drawerHeld(root: HTMLElement | null, menuOpen: boolean): boolean {
    return menuOpen || !!root?.querySelector('[aria-expanded="true"]:not([data-testid="ad-drawer-tab"])')
        || !!document.querySelector('[data-testid="st-confirm"]');
}

export default function ADTakesDrawer() {
    const { view, all, focusId, inChat, setView } = useADDrawer();
    const open = view === 'open';
    const reduced = useReducedMotion();
    // What this chat made or used — re-read whenever one of its records changes.
    const turns = useADConversationStore((s) => s.turns);
    const allResults = useMakeBox((s) => s.results);
    const chatProject = useADConversationStore((s) => s.activeProjectId);
    const results = useMemo(() => resultsOfProject(allResults, chatProject), [allResults, chatProject]); // H3 KR4-9
    const marks = useMakeBox((s) => s.marks);
    const running = useMakeBox((s) => s.running);
    const pictureRefs = useMakeBox((s) => s.picture.refs);
    const wired = useSegmentWired((s) => s.byId);
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    const jobs = useJobStatus((s) => s.jobs);
    const shots = useSegments((s) => s.segments);
    const bin = useBinAssets();
    const projectLoading = useProjectStillLoading();
    const folders = useBinFolders();
    const [tools, setTools] = useState(false);
    useEffect(() => { loadDrawerTools().then(() => setTools(true), loud); }, []);
    const media = useMemo(() => liveChatMedia(), [turns, results, pictureRefs, wired, entities, tools]); // eslint-disable-line react-hooks/exhaustive-deps
    const ids = useMemo(() => liveChatBinIds(media, bin), [media, bin]);
    const items = useMemo(() => drawerAssets(bin, ids, all), [bin, ids, all]);
    // Making: a Make box Generate still running, a Retake making, a job this chat started that is still on the list.
    const making = (['video', 'picture'] as const).some((m) => running[m]) || results.some((r) => marks[r.id]?.busy)
        || chatJobIds(media.refs).some((id) => jobs[id] && jobs[id].phase !== 'failed');
    const failures = media.failures;
    // Red tab = a failed take the user has not seen yet; opening the drawer = seen (saved per chat).
    const seenFailures = useSeenFailures();
    const unseen = failures.filter((f) => !seenFailures?.[f.id]);
    useEffect(() => { if (open && unseen.length) useADDrawer.getState().markSeen(unseen.map((f) => f.id)); }, [open, unseen.length]); // eslint-disable-line react-hooks/exhaustive-deps
    // The tab counts what is IN it (a card still full in the chat has not dropped in yet).
    const shown = items.filter((a) => !inChat[a.id]);
    const count = shown.length;
    // ONE soft glow when the count goes up (a card dropped in / a take landed). Never on the first draw, never looping.
    const [glow, setGlow] = useState(false);
    const seen = useRef<number | null>(null);
    useEffect(() => {
        const before = seen.current;
        seen.current = count;
        if (before == null || count <= before) return;
        setGlow(true);
        const t = setTimeout(() => setGlow(false), GLOW_MS);
        return () => clearTimeout(t);
    }, [count]);
    // Which asset the open card shows: the one pointed at, else the newest (‹ › step through the rest).
    const [idx, setIdx] = useState(0);
    useEffect(() => { if (open) setIdx(Math.max(0, shown.findIndex((a) => a.id === focusId))); }, [open, focusId]); // eslint-disable-line react-hooks/exhaustive-deps
    const at = Math.min(idx, Math.max(0, count - 1));
    const cur = shown[at];
    // Open: Esc, a click on the chat, or the mouse leaving tucks it back into the edge.
    const rootRef = useRef<HTMLDivElement>(null);
    const leaveT = useRef<ReturnType<typeof setTimeout> | null>(null);
    const stay = () => { if (leaveT.current) { clearTimeout(leaveT.current); leaveT.current = null; } };
    useEffect(() => stay, []);
    const menuOpen = useRef(false);
    // Out → tuck after LEAVE_MS; while a menu from the drawer is up, check again after it (back in = stay() cancels).
    const tuckSoon = () => { stay(); leaveT.current = setTimeout(() => (drawerHeld(rootRef.current, menuOpen.current) ? tuckSoon() : setView('tab')), LEAVE_MS); };
    useEffect(() => {
        if (!open) return;
        const key = (e: KeyboardEvent) => {
            // Esc with a menu up closes only the menu (Radix); the next Esc tucks.
            if (e.key === 'Escape') { if (!drawerHeld(rootRef.current, menuOpen.current)) setView('tab'); return; }
            // ← older · → newer (like ‹ ›) — never while typing in a box.
            const t = e.target as HTMLElement | null;
            if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
            e.preventDefault();
            setIdx((i) => Math.max(0, Math.min(count - 1, Math.min(i, count - 1) + (e.key === 'ArrowLeft' ? 1 : -1))));
        };
        const down = (e: PointerEvent) => {
            const t = e.target as Element | null;
            if (t && !rootRef.current?.contains(t) && t.closest?.('.ad-transcript, .ad-box')) setView('tab');
        };
        window.addEventListener('keydown', key);
        document.addEventListener('pointerdown', down, true);
        return () => { window.removeEventListener('keydown', key); document.removeEventListener('pointerdown', down, true); };
    }, [open, setView, count]);
    // Right-click = the Bin's own menu + handlers (no copies).
    const act = useBinItemActions();
    const [menu, setMenu] = useState<{ asset: BinAsset; x: number; y: number; url?: string } | null>(null);
    menuOpen.current = !!menu;
    const onMenu = (asset: BinAsset, x: number, y: number) => {
        setMenu({ asset, x, y });
        resolveMediaUrls([asset.mediaKey]).then((m) => setMenu((c) => (c?.asset.id === asset.id ? { ...c, url: m.get(asset.mediaKey) } : c)))
            .catch(loud);
    };
    // 0 in it = only the faint tab: never red (ad-drawer-4).
    const status = making ? ' is-making' : unseen.length && count > 0 ? ' is-failed' : '';
    return (
        <div ref={rootRef} className={`ad-dt${open ? ' is-open' : ''}`} data-testid="ad-drawer" data-view={view} data-all={String(all)}
            onPointerEnter={() => { stay(); if (!open) setView('open'); }}
            onPointerLeave={tuckSoon}>
            <button type="button" data-testid="ad-drawer-tab" aria-expanded={open}
                className={`ad-dt__tab${status}${glow ? ' is-glow' : ''}${count === 0 && !making ? ' is-faint' : ''}`}
                title={open ? 'Tuck the drawer back (Esc)' : `What this chat made or used — ${count} in the drawer${making ? ', making…' : ''}${status === ' is-failed' ? `, ${unseen.length} take${unseen.length === 1 ? '' : 's'} failed (in the chat)` : ''}`}
                onClick={() => setView(open ? 'tab' : 'open')}>
                <span className="ad-dt__arrow" aria-hidden>{open ? '▸' : '◂'}</span>
                <span className="ad-dt__count" data-testid="ad-drawer-count">{projectLoading ? "" : count}</span>
                {making && <span className="ad-dt__breath" data-testid="ad-drawer-breath" aria-label="making" />}
            </button>
            {open && (
                <div className="ad-dt__reach" data-testid="ad-drawer-reach">
                <aside className={`ad-dt__panel${reduced ? '' : ' is-sliding'}`} data-testid="ad-drawer-panel" aria-label="What this chat made or used (the Bin)">
                    {cur ? <DrawerCard key={cur.id} a={cur} r={resultOf(results, cur)} {...rowName(cur, resultOf(results, cur), shots)} onMenu={onMenu} />
                        : projectLoading ? <div className="ad-dt__none"><LoadingLine text="Opening your project…" /></div>
                        : <div className="ad-dt__none">{all ? 'The Bin is empty.' : 'Nothing made or used in this chat yet.'}</div>}
                    <div className="ad-dt__foot">
                        {count > 1 && <>
                            <button type="button" className="ad-dt__step" data-testid="ad-drawer-older" aria-label="Older" title="Older (←)" disabled={at >= count - 1} onClick={() => setIdx(at + 1)}>‹</button>
                            <span className="ad-dt__pos" data-testid="ad-drawer-pos">{count - at} of {count}</span>
                            <button type="button" className="ad-dt__step" data-testid="ad-drawer-newer" aria-label="Newer" title="Newer (→)" disabled={at === 0} onClick={() => setIdx(at - 1)}>›</button>
                        </>}
                        <button type="button" className="ad-dt__bin" onClick={() => usePipelineUIStore.getState().setShowBin(true)}>Full Bin</button>
                    </div>
                </aside>
                </div>
            )}
            {menu && (
                <BinContextMenu x={menu.x} y={menu.y} asset={menu.asset} resolvedUrl={menu.url} onClose={() => setMenu(null)}
                    onQuickLook={(a) => { try { openBinQuickLook(a.id); } catch (e) { loud(e); } }}
                    onSendToCanvas={(a) => { if (menu.url) sendBinAssetToCanvas(a, menu.url); }}
                    onDownload={act.download} onGetInfo={act.getInfo} onDelete={act.remove}
                    folders={folders} onMoveToFolder={act.moveToFolder} />
            )}
            {act.infoAsset && (
                <BinInfoPanel asset={act.infoAsset} folderLabel={folders.find((f) => f.id === act.infoAsset!.folderId)?.label} onClose={() => act.setInfoAsset(null)} />
            )}
        </div>
    );
}
