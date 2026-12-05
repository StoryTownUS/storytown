/* ═══════════════════════════════════════════════════════════════
   StepInside.tsx — Directive #71: "Step Into the Image"

   The Muybridge spatial Edit. A wired still is reconstructed into a
   navigable 3D world (WorldLabs Marble — BYOK, propose-then-fire),
   the director flies to the POV they actually wanted, picks a lens,
   and captures that frame as a durable new take (#70 media-vault path).

   Two panes inside the overlay:
     · Reshoot  — OUR splat viewer (three.js + @sparkjsdev/spark on the
                  world's SPZ asset). Full camera control + Capture.
                  This exists because the Marble embed is a cross-origin
                  iframe: its pixels are unreachable from the parent
                  (Task 0 finding), so capture MUST be self-hosted.
     · Marble   — WorldLabs' own embed viewer (worldUrl iframe), the
                  highest-quality look-around. View-only.

   Honest limits (#71 §5): single-image reconstruction = modest camera
   freedom. UI copy says "reframe and reshoot", never "fly anywhere".
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useEdges, useReactFlow } from '@xyflow/react';
import { getProviderConfig } from '@/lib/providerStore';
import { appToast } from '@/hooks/use-app-toast';
import { LoadingLine } from '@/components/ui/loading-line';

/* ─── Persisted world info (lives in node toolParams — survives reload) ─── */
export interface StepInsideWorld {
    worldId?: string;
    /** Set while the generation is still cooking — resumed via "Check again" */
    operationId?: string;
    worldUrl?: string;
    spzUrl?: string;
    status: 'ready' | 'pending';
}

/** blob:/object URLs die at the API boundary — ship base64 instead.
 *  Downscaled to ≤2048px JPEG: a full-res still makes a multi-MB JSON body
 *  that chokes the route ("Invalid JSON body"); Marble doesn't need it. */
async function toDataUrl(url: string, maxEdge = 2048): Promise<string> {
    const blob = await fetch(url).then(r => r.blob());
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not read the source image (no 2d context)');
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return canvas.toDataURL('image/jpeg', 0.92);
}

/* Lens (mm, full-frame) → vertical FOV in degrees */
function fovForLens(mm: number): number {
    return (2 * Math.atan(12 / mm) * 180) / Math.PI;
}
const LENSES = [24, 35, 50, 85];

/* Proxy remote SPZ through our media proxy (CORS-safe for the splat loader) */
function proxied(url: string): string {
    return `/api/proxy-media?url=${encodeURIComponent(url)}`;
}

/* One-click arming (Directive §5). A modifier node's id is minted as
   `reframe-<Date.now()>` at creation; on project RELOAD those ids are old. So a
   node whose timestamp is within a short window of "now" was just created by the
   user picking the tool — that (and only that) auto-opens the working overlay, so
   selecting the tool == armed with no redundant second click. */
const FRESH_NODE_MS = 12_000;
function isFreshlyCreatedNode(nodeId: string): boolean {
    const m = /^reframe-(\d{10,})$/.exec(nodeId);
    if (!m) return false;
    const ts = Number(m[1]);
    return Number.isFinite(ts) && Date.now() - ts < FRESH_NODE_MS;
}
/** Fired-once guard, keyed by node id — survives re-render/StrictMode remount. */
const AUTO_OPENED = new Set<string>();

/* ═══════════════════════════════════════════════════════════════
   Chip — the door on the modifier node ("Edit — Step Inside")
   ═══════════════════════════════════════════════════════════════ */
export default function StepInsidePassiveChip({ nodeId, data }: {
    nodeId: string;
    data: Record<string, unknown>;
}) {
    const [open, setOpen] = useState(false);
    const edges = useEdges();
    const rf = useReactFlow();

    const sourceUrl = data.sourceImageUrl as string | undefined;
    const savedWorld = (data.toolParams as Record<string, unknown>)?.world as StepInsideWorld | undefined;

    const onToolParamsChange = data.onToolParamsChange as
        | ((nodeId: string, params: Record<string, unknown>) => void)
        | undefined;

    /* Resolve the wired source card's shot identity for take-landing */
    const inEdge = edges.find(e => e.target === nodeId && e.targetHandle === 'image-in');
    const srcNode = inEdge ? rf.getNode(inEdge.source) : undefined;
    const srcData = srcNode?.data as Record<string, unknown> | undefined;
    const shotRowId = srcData?.shotRowId as string | undefined;
    const shotLabel = (srcData?.shotCode as string) || (srcData?.shotLabel as string) || (srcData?.label as string) || undefined;

    const handleSaveWorld = useCallback((world: StepInsideWorld) => {
        onToolParamsChange?.(nodeId, {
            ...((data.toolParams as Record<string, unknown>) ?? {}),
            world,
        });
    }, [nodeId, data.toolParams, onToolParamsChange]);

    const portalTarget = typeof document !== 'undefined' ? document.body : null;

    /* §5 one-click arming: a just-created node opens its cockpit immediately once
       the wired image has resolved — no intermediate "click here to start" button.
       Guarded to fire once per node and never on reload (old node ids). The metered
       "Build 3D World" fire inside the overlay is a separate, deliberate confirm. */
    useEffect(() => {
        if (AUTO_OPENED.has(nodeId)) return;
        if (!sourceUrl) return;                  // wait for the wired source to resolve
        if (!isFreshlyCreatedNode(nodeId)) return;
        AUTO_OPENED.add(nodeId);
        setOpen(true);
    }, [nodeId, sourceUrl]);

    return (
        <>
            <div className="muybridge-edit-chip">
                <button
                    className="muybridge-edit-open nodrag"
                    onClick={(e) => { e.stopPropagation(); setOpen(true); }}
                    onPointerDown={(e) => e.stopPropagation()}
                    disabled={!sourceUrl}
                    title={sourceUrl ? 'Step inside the image — reframe and reshoot' : 'Wire an image into this node first'}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /><path d="M3.6 9h16.8" /><path d="M3.6 15h16.8" /><path d="M12 3a15 15 0 0 1 0 18" />
                    </svg>
                    {savedWorld ? 'Re-enter world' : 'Step Inside'}
                </button>
                <span className="muybridge-edit-chip__hint">
                    {sourceUrl
                        ? (savedWorld ? '3D world ready — reframe and reshoot' : 'Rebuild the image as a 3D set')
                        : 'Wire an image to step inside'}
                </span>
            </div>

            {open && sourceUrl && portalTarget && createPortal(
                <StepInsideOverlay
                    sourceImageUrl={sourceUrl}
                    nodeId={nodeId}
                    shotRowId={shotRowId}
                    shotLabel={shotLabel}
                    savedWorld={savedWorld}
                    onSaveWorld={handleSaveWorld}
                    onClose={() => setOpen(false)}
                />,
                portalTarget,
            )}
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════
   Overlay — the cockpit
   ═══════════════════════════════════════════════════════════════ */
function StepInsideOverlay({ sourceImageUrl, nodeId, shotRowId, shotLabel, savedWorld, onSaveWorld, onClose }: {
    sourceImageUrl: string;
    nodeId: string;
    shotRowId?: string;
    shotLabel?: string;
    savedWorld?: StepInsideWorld;
    onSaveWorld: (w: StepInsideWorld) => void;
    onClose: () => void;
}) {
    const [phase, setPhase] = useState<'propose' | 'building' | 'ready' | 'error'>(
        savedWorld?.status === 'ready' ? 'ready' : 'propose',
    );
    const [world, setWorld] = useState<StepInsideWorld | undefined>(savedWorld);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<'reshoot' | 'marble'>('reshoot');
    const [saving, setSaving] = useState(false);
    const [captureCount, setCaptureCount] = useState(0);
    const captureRef = useRef<(() => string | null) | null>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    /* ── Build (propose-then-fire: only ever runs from the button) ── */
    const handleBuild = useCallback(async (existing?: StepInsideWorld) => {
        const key = getProviderConfig().worldlabsKey;
        if (!key) {
            setError('World Labs API key is missing. Add it in Settings → World Labs.');
            setPhase('error');
            return;
        }
        setPhase('building');
        setError(null);
        try {
            // Resume a ready world or a cooking operation — never re-bill.
            const resume = existing?.status === 'ready' && existing.worldId
                ? { worldId: existing.worldId }
                : existing?.operationId ? { operationId: existing.operationId } : {};
            const isFresh = !('worldId' in resume) && !('operationId' in resume);
            const res = await fetch('/api/worldlabs-generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    locationId: nodeId,
                    ...resume,
                    prompt: 'Reconstruct this exact scene as a navigable 3D environment. Preserve the composition, lighting, materials, and mood of the photograph.',
                    // Marble can't fetch this tab's blob: URLs — send base64.
                    imageUrl: isFresh ? await toDataUrl(sourceImageUrl) : undefined,
                    worldlabsKey: key,
                }),
            });
            const json = await res.json();
            if (json.worldStatus === 'ready' && json.worldUrl) {
                const w: StepInsideWorld = { worldId: json.worldId, worldUrl: json.worldUrl, spzUrl: json.spzUrl, status: 'ready' };
                setWorld(w);
                onSaveWorld(w);   // survives reload — no re-billing on re-open
                setPhase('ready');
                if (!json.spzUrl) setTab('marble');
                return;
            }
            if (json.worldStatus === 'pending' && json.operationId) {
                // Timed out server-side but still cooking — keep the operation so "check again" is free
                const w: StepInsideWorld = { operationId: json.operationId, status: 'pending' };
                setWorld(w);
                onSaveWorld(w);
                setError(json.error || 'World is still building. Check again in a minute — no re-billing, the same generation resumes.');
                setPhase('error');
                return;
            }
            // #70B lesson: a failure must be LOUD — never a silent blank.
            throw new Error(json.error || `World generation failed (HTTP ${res.status})`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setError(msg);
            setPhase('error');
            appToast.error('Step Inside — world build failed', msg, 'Muybridge · Step Inside');
        }
    }, [nodeId, sourceImageUrl, onSaveWorld]);

    /* ── Capture → durable take (#70 media-vault path — zero blob:-only saves) ── */
    const handleCapture = useCallback(async () => {
        const dataUrl = captureRef.current?.();
        if (!dataUrl) {
            appToast.error('Capture failed', 'The 3D viewer has no frame yet.', 'Muybridge · Step Inside');
            return;
        }
        setSaving(true);
        try {
            const { useProjectStore } = await import('@/stores/project-store');
            const { putMediaToBin } = await import('@/lib/bin-media');
            const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
            const { MediaKey } = await import('@/lib/schema');
            const pStore = useProjectStore.getState();
            const projectId = pStore.project?.id;
            if (!projectId) throw new Error('No project loaded');

            const blob = await fetch(dataUrl).then(r => r.blob());
            const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

            if (shotRowId) {
                // Lands as a real TAKE on the wired shot (same path as generation)
                const row = pStore.project?.shotRows.find(r => r.id === shotRowId);
                const versions = row?.media?.imageVersions ?? [];
                const meta = row?.media?.imageVersionMeta ?? [];
                const takeLabel = `Take ${String.fromCharCode(65 + versions.length)}`;
                const mediaKey = MediaKey.shotImageVersion(projectId, shotRowId, takeId);
                await putMediaToBin(blob, {
                    mediaKey,
                    type: 'shot',
                    label: `${shotLabel || 'Shot'} — POV ${takeLabel}`,
                    shotRowId,
                    lineage: { modifier: 'step-inside', recipeLine: 'Step Inside — reshot POV from 3D world' },
                });
                setCachedMediaUrl(mediaKey, dataUrl);
                pStore.updateShotRow(shotRowId, {
                    media: {
                        ...(row?.media ?? {}),
                        imageRef: mediaKey,
                        imageVersions: [...versions, mediaKey],
                        imageVersionMeta: [...meta, {
                            ref: mediaKey,
                            generatedAt: Date.now(),
                            provider: 'worldlabs-step-inside',
                            label: takeLabel,
                        }],
                    },
                });
                appToast.success(`POV captured → ${takeLabel}`, undefined, 'Muybridge · Step Inside');
            } else {
                // No shot wired (e.g. import/angle card) → lands in the Bin, still durable
                const mediaKey = `bin-asset:${projectId}:step-inside:${takeId}`;
                await putMediaToBin(blob, {
                    mediaKey,
                    type: 'shot',
                    label: 'Step Inside POV',
                    lineage: { modifier: 'step-inside', recipeLine: 'Step Inside — reshot POV from 3D world' },
                });
                setCachedMediaUrl(mediaKey, dataUrl);
                appToast.success('POV captured → Bin', undefined, 'Muybridge · Step Inside');
            }
            setCaptureCount(c => c + 1);
        } catch (err) {
            // Loud, never silent (#70B)
            const msg = err instanceof Error ? err.message : String(err);
            appToast.error('POV capture could not be saved', msg, 'Muybridge · Step Inside');
        }
        setSaving(false);
    }, [shotRowId, shotLabel]);

    return (
        <div className="muybridge-crop-overlay" onClick={onClose} role="dialog" aria-label="Step Inside — reframe and reshoot">
            <div
                className="muybridge-crop-overlay__content muybridge-edit-overlay__content"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                style={{ display: 'flex', flexDirection: 'column', width: 'min(1200px, 94vw)', height: 'min(760px, 92vh)' }}
            >
                {/* ── Header ── */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                    <strong style={{ fontSize: '0.9rem', letterSpacing: '0.04em' }}>STEP INSIDE</strong>
                    <span style={{ opacity: 0.55, fontSize: '0.78rem' }}>
                        {shotLabel ? `${shotLabel} · ` : ''}reframe and reshoot — parallax, push-in, reframe (not a full orbit)
                    </span>
                    <div style={{ flex: 1 }} />
                    {phase === 'ready' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                            <button className="nodrag" onClick={() => setTab('reshoot')}
                                style={tabBtn(tab === 'reshoot')} disabled={!world?.spzUrl}
                                title={world?.spzUrl ? 'Our viewer — capture POVs' : 'No splat asset — Marble view only'}>
                                Reshoot
                            </button>
                            <button className="nodrag" onClick={() => setTab('marble')} style={tabBtn(tab === 'marble')}>
                                Marble viewer
                            </button>
                        </div>
                    )}
                    <button className="nodrag" onClick={onClose} style={{ ...tabBtn(false), fontSize: '1rem', lineHeight: 1 }} title="Close (Esc)">✕</button>
                </div>

                {/* ── Body ── */}
                <div style={{ flex: 1, position: 'relative', minHeight: 0 }}>
                    {phase === 'propose' && (
                        <CenterCol>
                            <img src={sourceImageUrl} alt="Source" style={{ maxWidth: 420, maxHeight: 260, borderRadius: 8, objectFit: 'contain', opacity: 0.9 }} />
                            <p style={{ opacity: 0.7, maxWidth: 460, textAlign: 'center', fontSize: '0.85rem' }}>
                                Rebuild this image as a navigable 3D set (WorldLabs Marble, ~1–2 min).
                                Metered on your World Labs key — one build per image; re-opening reuses the same world.
                            </p>
                            <button className="muybridge-edit-open nodrag" onClick={() => handleBuild(world)} style={{ fontSize: '0.9rem', padding: '10px 22px' }}>
                                {world?.operationId ? '↻ Check build status' : '⚡ Build 3D World'}
                            </button>
                        </CenterCol>
                    )}

                    {phase === 'building' && (
                        <CenterCol>
                            <div className="vpb-spinner-sm" />
                            <p style={{ opacity: 0.7, fontSize: '0.85rem' }}>Reconstructing the world… this takes a minute or two.</p>
                        </CenterCol>
                    )}

                    {phase === 'error' && (
                        <CenterCol>
                            <p style={{ color: '#ff7b72', maxWidth: 520, textAlign: 'center', fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>✕ {error}</p>
                            <button className="muybridge-edit-open nodrag" onClick={() => handleBuild(world)}>
                                {world?.worldId || world?.operationId ? '↻ Check again' : '↻ Retry'}
                            </button>
                        </CenterCol>
                    )}

                    {phase === 'ready' && world && (
                        tab === 'marble' ? (
                            <iframe
                                src={world.worldUrl || ''}
                                title="Marble world"
                                style={{ width: '100%', height: '100%', border: 0, background: '#000' }}
                                allow="fullscreen; xr-spatial-tracking"
                            />
                        ) : world.spzUrl ? (
                            <SplatViewer
                                spzUrl={proxied(world.spzUrl)}
                                captureRef={captureRef}
                                onCapture={handleCapture}
                                saving={saving}
                                captureCount={captureCount}
                            />
                        ) : (
                            <CenterCol>
                                <p style={{ opacity: 0.7, fontSize: '0.85rem', maxWidth: 460, textAlign: 'center' }}>
                                    This world has no downloadable splat asset, so capture is unavailable —
                                    use the Marble viewer tab to look around.
                                </p>
                            </CenterCol>
                        )
                    )}
                </div>
            </div>
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════
   SplatViewer — our own three.js + Spark renderer.
   Full camera control (orbit = look, right-drag/pan = truck for
   parallax, scroll = dolly), lens picker, and pixel-true Capture.
   ═══════════════════════════════════════════════════════════════ */
function SplatViewer({ spzUrl, captureRef, onCapture, saving, captureCount }: {
    spzUrl: string;
    captureRef: React.MutableRefObject<(() => string | null) | null>;
    onCapture: () => void;
    saving: boolean;
    captureCount: number;
}) {
    const mountRef = useRef<HTMLDivElement>(null);
    const camRef = useRef<{ setFov: (fov: number) => void } | null>(null);
    const [lens, setLens] = useState(35);
    const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
    const [loadError, setLoadError] = useState<string | null>(null);

    useEffect(() => {
        let disposed = false;
        let cleanup: (() => void) | null = null;
        (async () => {
            try {
                const THREE = await import('three');
                const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
                const { addSpark, makeSplat } = await import('@/lib/set3d/set-scene');
                if (disposed || !mountRef.current) return;

                const el = mountRef.current;
                const w = el.clientWidth || 960;
                const h = el.clientHeight || 540;

                const scene = new THREE.Scene();
                const camera = new THREE.PerspectiveCamera(fovForLens(35), w / h, 0.01, 1000);
                // Marble worlds are captured from the origin — start there, looking into the scene.
                camera.position.set(0, 0, 0);

                // preserveDrawingBuffer so Capture reads true pixels
                const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
                renderer.setSize(w, h);
                renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
                el.appendChild(renderer.domElement);

                await addSpark(renderer, scene);

                // set-viewer 2026-11-29: the ONE splat setup (lib/set3d/set-scene.ts — Marble's 180° about X).
                const mesh = await makeSplat({ url: spzUrl });
                mesh.initialized.then(() => { if (!disposed) setLoadState('ready'); }, (err: unknown) => {
                    if (!disposed) { setLoadState('error'); setLoadError(err instanceof Error ? err.message : String(err)); }
                });
                scene.add(mesh);

                const controls = new OrbitControls(camera, renderer.domElement);
                controls.target.set(0, 0, -1);      // look-around pivot just ahead of the lens
                controls.enableDamping = true;
                controls.dampingFactor = 0.08;
                controls.screenSpacePanning = true; // right-drag truck/pedestal = the parallax move
                controls.zoomSpeed = 0.6;
                controls.rotateSpeed = 0.45;

                renderer.setAnimationLoop(() => {
                    controls.update();
                    renderer.render(scene, camera);
                });

                camRef.current = {
                    setFov: (fov: number) => { camera.fov = fov; camera.updateProjectionMatrix(); },
                };
                captureRef.current = () => {
                    try {
                        renderer.render(scene, camera);
                        return renderer.domElement.toDataURL('image/jpeg', 0.95);
                    } catch { return null; }
                };

                cleanup = () => {
                    renderer.setAnimationLoop(null);
                    controls.dispose();
                    try { el.removeChild(renderer.domElement); } catch { /* already gone */ }
                    renderer.dispose();
                };
            } catch (err) {
                if (!disposed) {
                    setLoadState('error');
                    setLoadError(err instanceof Error ? err.message : String(err));
                }
            }
        })();
        return () => { disposed = true; captureRef.current = null; cleanup?.(); };
    // ponytail: viewer sized once at mount — reopen the overlay to re-fit after a window resize
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [spzUrl]);

    const pickLens = (mm: number) => {
        setLens(mm);
        camRef.current?.setFov(fovForLens(mm));
    };

    return (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
            <div ref={mountRef} style={{ flex: 1, minHeight: 0, background: '#000', position: 'relative' }}>
                {loadState === 'loading' && (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.6)', fontSize: '0.85rem' }}>
                        <LoadingLine text="Loading splats…" />
                    </div>
                )}
                {loadState === 'error' && (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ff7b72', fontSize: '0.85rem', padding: 24, textAlign: 'center' }}>
                        ✕ 3D viewer failed: {loadError}
                        {loadError?.includes('Cannot find module') || loadError?.includes('Failed to fetch dynamically') ?
                            ' — run `npm install` (the @sparkjsdev/spark renderer is a new dependency).' : ''}
                    </div>
                )}
            </div>
            {/* ── Cockpit bar ── */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <span style={{ opacity: 0.55, fontSize: '0.72rem' }}>drag = look · right-drag = truck · scroll = push-in</span>
                <div style={{ flex: 1 }} />
                <span style={{ opacity: 0.55, fontSize: '0.75rem' }}>LENS</span>
                {LENSES.map(mm => (
                    <button key={mm} className="nodrag" onClick={() => pickLens(mm)} style={tabBtn(lens === mm)}>
                        {mm}mm
                    </button>
                ))}
                <div style={{ width: 16 }} />
                <button
                    className="muybridge-edit-open nodrag"
                    onClick={onCapture}
                    disabled={saving || loadState !== 'ready'}
                    title="Capture this POV as a new take"
                >
                    {saving ? 'Saving…' : `◉ Capture POV${captureCount ? ` (${captureCount})` : ''}`}
                </button>
            </div>
        </div>
    );
}

/* ─── tiny style helpers ─── */
function tabBtn(active: boolean): React.CSSProperties {
    return {
        background: active ? 'rgba(255,215,0,0.18)' : 'rgba(255,255,255,0.06)',
        border: `1px solid ${active ? 'rgba(255,215,0,0.5)' : 'rgba(255,255,255,0.12)'}`,
        color: active ? '#ffd700' : 'rgba(255,255,255,0.75)',
        borderRadius: 6,
        padding: '4px 10px',
        fontSize: '0.75rem',
        cursor: 'pointer',
    };
}

function CenterCol({ children }: { children: React.ReactNode }) {
    return (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
            {children}
        </div>
    );
}
