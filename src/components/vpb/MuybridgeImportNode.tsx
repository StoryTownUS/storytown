'use client';

import { editResultName } from '@/lib/bin-naming';
import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import React, { memo, useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Handle, Position, NodeProps } from '@xyflow/react';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { SIGNAL_METAL, bodyColor, type SignalKind } from './cascade-palette';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { CommandDialHub } from './MuybridgeCardNode';
import BinQuickLook, { type BinQuickLookAsset } from './BinQuickLook';
import { ImageEditor } from '@/components/ImageEditor';
import '@/components/ImageEditLightbox.css';
import { putMediaToBin } from '@/lib/bin-media';
import { CardZones } from './muybridge-card-zones';
import { StCard, StCardHead } from './card/StCard';
import { CardMedia } from './card/CardMedia';
import { useMediaAspect } from './card-media-shape';
import { withLightBox, CARD_W, HEAD_H, SOUND_ROW_H, dataStr } from './card/light-box';
import { useToastStore } from '@/stores/toast-store';
import { appToast } from '@/hooks/use-app-toast';
import { saveExport } from '@/lib/authorship/app/export-door';
import { LoadingLine } from '@/components/ui/loading-line';

export interface ImportNodeData {
    label: string;
    /** Runtime display URL (may be blob: — do NOT persist across sessions) */
    imageUrl?: string | null;
    /** Durable media key for IDB re-resolution (survives reload) */
    mediaKey?: string | null;
    /** 'image' | 'video' | 'audio' — drives the color + output port */
    mediaType?: 'image' | 'video' | 'audio';
    onDelete?: () => void;
    /** Adds a modifier node wired from this import's image-out — same flow as shot cards. */
    onAddModifier?: (nodeId: string, toolKey: string) => void;
    [key: string]: unknown;
}

/** Detect media kind from a File (preferred) or a URL extension. Defaults to image. */
function detectMediaType(file?: File | null, url?: string | null): 'image' | 'video' | 'audio' {
    if (file) {
        if (file.type.startsWith('video/')) return 'video';
        if (file.type.startsWith('audio/')) return 'audio';
        return 'image';
    }
    if (url) {
        if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url)) return 'video';
        if (/\.(mp3|wav|m4a|ogg|aac|flac)(\?|#|$)/i.test(url)) return 'audio';
    }
    return 'image';
}

/* Output port per media kind — single port, colored by signal (cascade-palette). */
const PORT_BY_TYPE: Record<'image' | 'video' | 'audio', { id: string; kind: SignalKind; label: string }> = {
    image: { id: 'image-out', kind: 'image', label: 'Image' },
    video: { id: 'video-out', kind: 'video', label: 'Clip' },
    audio: { id: 'audio-out', kind: 'audio', label: 'Audio' },
};

/* ── Tiny inline icons (no emoji) ── */
const IconMedia = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.6" /><path d="M21 16l-5-5L5 19" />
    </svg>
);
const IconVideo = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3" />
    </svg>
);
const IconAudio = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 18V6l10-2v12" /><circle cx="6" cy="18" r="2.5" /><circle cx="16" cy="16" r="2.5" />
    </svg>
);

const MuybridgeImportNode = memo(function MuybridgeImportNode({ id, data, selected }: NodeProps) {
    const d = data as ImportNodeData;
    const [label, setLabel] = useState(d.label || 'Import');
    const [toolsOpen, setToolsOpen] = useState(false);   // palette open state (lifted, same as card nodes)
    const [imageUrl, setImageUrl] = useState<string | null>(d.imageUrl || null);
    const [mediaType, setMediaType] = useState<'image' | 'video' | 'audio'>(
        d.mediaType || detectMediaType(null, d.imageUrl),
    );
    const [isDragOver, setIsDragOver] = useState(false);
    const [imgError, setImgError] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const resolvedRef = useRef(false);

    // Resolve from mediaKey on mount (survives reload). Classifies the media TYPE from the
    // key prefix (import-video → video, etc.) so dragged clips/audio render as clips/audio,
    // and adopts the durable URL. A failed resolution KEEPS the existing imageUrl (e.g. the
    // blob handed in by a fresh Bin drop) — clobbering it to null is what left nodes blank.
    // MEMORY: after reload, display only needs a poster THUMB — imported clips
    // are 10–20 MB each and used to be fully hydrated here. Full-res resolves
    // on demand (QuickLook, download, or when wired — the graph resolves from
    // d.mediaKey at run/wiring time).
    const [posterOnly, setPosterOnly] = useState(false);
    useEffect(() => {
        if (resolvedRef.current) return;
        const mk = d.mediaKey;
        if (!mk) return;
        resolvedRef.current = true;
        void (async () => {
            try {
                const { mediaRole } = await import('@/lib/bin-grouping');
                const kind = mediaRole(mk);
                setMediaType(kind);
                (d as Record<string, unknown>).mediaType = kind;
                const { resolveThumbUrl } = await import('@/lib/media-url-cache');
                const url = await resolveThumbUrl(mk);
                if (url) {
                    setImageUrl(url);
                    setImgError(false);
                    setPosterOnly(kind !== 'audio');
                    // d.imageUrl intentionally NOT written — consumers that need the
                    // real bytes (generation, wiring, export) resolve d.mediaKey.
                }
            } catch { /* keep existing imageUrl/type */ }
        })();
    }, [d]);

    const handleFile = useCallback((file: File) => {
        const kind = detectMediaType(file);
        const reader = new FileReader();
        reader.onload = () => {
            const url = reader.result as string;
            setImageUrl(url);
            setMediaType(kind);
            setImgError(false);
            (d as Record<string, unknown>).imageUrl = url;       // data URI persists safely
            (d as Record<string, unknown>).mediaType = kind;
            (d as Record<string, unknown>).mediaKey = null;      // local file isn't in the media store
        };
        reader.readAsDataURL(file);
    }, [d]);

    // Accept an asset dragged FROM the Bin (not just OS files). The Bin sets a JSON
    // payload on 'application/x-bin-asset'; we resolve its durable mediaKey to a playable
    // URL and classify by the key prefix (import-video → video, etc.) so clips play.
    const handleBinAsset = useCallback(async (raw: string) => {
        try {
            const parsed = JSON.parse(raw) as { mediaKey?: string; imageUrl?: string; label?: string };
            const mk = parsed.mediaKey;
            if (!mk) return;
            const [{ mediaRole }, { resolveMediaUrl }] = await Promise.all([
                import('@/lib/bin-grouping'),
                import('@/lib/media-url-cache'),
            ]);
            const kind = mediaRole(mk);
            const url = (await resolveMediaUrl(mk)) || parsed.imageUrl || '';
            if (!url) return;
            setMediaType(kind);
            setImageUrl(url);
            setImgError(false);
            if (parsed.label && !label) { setLabel(parsed.label); (d as Record<string, unknown>).label = parsed.label; }
            (d as Record<string, unknown>).imageUrl = url;
            (d as Record<string, unknown>).mediaType = kind;
            (d as Record<string, unknown>).mediaKey = mk;   // durable → re-resolves on reload
        } catch { /* malformed payload — ignore */ }
    }, [d, label]);

    const onDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault(); e.stopPropagation(); setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) { handleFile(file); return; }
        const binData = e.dataTransfer.getData('application/x-bin-asset');
        if (binData) void handleBinAsset(binData);
    }, [handleFile, handleBinAsset]);

    const onDragOver = useCallback((e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setIsDragOver(true); }, []);
    const onDragLeave = useCallback(() => setIsDragOver(false), []);
    const handleImgError = useCallback(() => { setImgError(true); setImageUrl(null); (d as Record<string, unknown>).imageUrl = null; }, [d]);

    // Sanctioned download (project rule: never browser "save as" — unique, project-related name).
    // Authorship 5b: goes through the export door — notice + Content Credentials. An import's
    // maker is unknown, so no digitalSource is ever typed by hand here.
    const handleDownload = useCallback(async () => {
        if (!imageUrl) return;
        try {
            // Poster-only display → download must fetch the REAL media, not the thumb
            const src = (posterOnly && d.mediaKey ? await resolveMediaUrl(d.mediaKey) : null) || imageUrl;
            const res = await fetch(src);
            if (!res.ok) throw new Error(`could not read the file (${res.status})`);
            const blob = await res.blob();
            const safe = (label || 'import').replace(/[^\w.-]+/g, '_');
            const ext = mediaType === 'video' ? 'mp4' : 'png';
            await saveExport(blob, `${safe}.${ext}`, { mediaKey: d.mediaKey });
        } catch (e) {
            appToast.error('Download failed: ' + (e instanceof Error ? e.message : String(e)));
        }
    }, [imageUrl, label, mediaType, posterOnly, d.mediaKey]);

    // The card takes the PICTURE's own shape (2026-10-18, the owner: "if the image has an aspect ratio, the card
    // needs that ratio — otherwise you're cropping it and not seeing what you have"). Before the media loads (or
    // for audio) it falls back to the film's format.
    // ONE CARD: the measure is the shared one (card-media-shape `useMediaAspect`, by URL — an edited picture's new URL
    // follows its own shape at once); the ONE frame (CardMedia) wears it, and so does the card root (--muybridge-aspect).
    const filmAspect = (useOutputAspect(s => s.aspect) || '16:9').replace(':', ' / ');
    const shape = useMediaAspect(imageUrl, filmAspect, d.mediaKey);   // known W×H by key first (lib/media-shape)
    const aspectCss = shape.aspect;
    const showMedia = !!imageUrl && !imgError;

    // Click a filled node → pop-up player (so clips actually play, audio plays, images zoom).
    const [showPlayer, setShowPlayer] = useState(false);
    useCloseWhenCanvasHidden(showPlayer, useCallback(() => setShowPlayer(false), []));
    useEffect(() => {
        if (!showPlayer) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowPlayer(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [showPlayer]);
    // Poster-only nodes lazy-load the REAL media for the player on open.
    const [fullUrl, setFullUrl] = useState<string | null>(null);
    useEffect(() => {
        if (!showPlayer || !posterOnly || fullUrl || !d.mediaKey) return;
        resolveMediaUrl(d.mediaKey).then(u => { if (u) setFullUrl(u); });
    }, [showPlayer, posterOnly, fullUrl, d.mediaKey]);
    const playerUrl = posterOnly ? (fullUrl ?? imageUrl) : imageUrl;
    // ── Image editor (double-click a picture) — the result becomes this card's picture, saved in the Bin ──
    const [editSrc, setEditSrc] = useState<string | null>(null);
    const openEditor = useCallback(async () => {
        // Edit the full-size picture, never the small thumb shown on the card
        const src = (d.mediaKey ? await resolveMediaUrl(d.mediaKey) : null) || imageUrl;
        if (src) setEditSrc(src);
    }, [d.mediaKey, imageUrl]);
    const handleEditorResult = useCallback(async (newUrl: string, meta?: { recipe?: unknown }) => {
        try {
            const blob = await (await fetch(newUrl)).blob();
            const mediaKey = `edit:${(d.mediaKey || id).split(':').pop()}-${Date.now()}`;
            await putMediaToBin(blob, {
                mediaKey, type: 'edit', label: editResultName(label, meta?.recipe as { tool?: unknown; mode?: unknown } | undefined),
                lineage: { modifier: 'edit', ...(meta?.recipe ? { recipe: { tool: 'edit', params: meta.recipe as Record<string, unknown>, engine: 'image-editor', timestamp: Date.now() } } : {}) },
            });
            const url = (await resolveMediaUrl(mediaKey)) || newUrl;
            setImageUrl(url); setImgError(false); setPosterOnly(false);
            (d as Record<string, unknown>).mediaKey = mediaKey;          // durable — survives reload
            (d as Record<string, unknown>).imageUrl = null;
            useToastStore.getState().showToast('Edited picture saved — the card and the Bin have the new version.', 'success');
        } catch (err) {
            useToastStore.getState().showToast(`Couldn't save the edited picture: ${err instanceof Error ? err.message : String(err)}`, 'error');
        }
    }, [d, id, label]);
    const port = PORT_BY_TYPE[mediaType];
    const tint = bodyColor(SIGNAL_METAL[port.kind]);
    // Empty = neutral; filled = tinted by the media's signal color.
    const cardStyle: React.CSSProperties = showMedia
        ? { borderColor: bodyColor(SIGNAL_METAL[port.kind], 0.6), boxShadow: `0 0 0 1px ${bodyColor(SIGNAL_METAL[port.kind], 0.25)}, 0 6px 20px rgba(0,0,0,0.45)` }
        : {};

    return (
        <>
        <StCard
            kind="importNode"
            selected={selected}
            failed={imgError}
            className="muybridge-import-card"
            style={{ ...cardStyle, ['--muybridge-aspect' as string]: aspectCss }}
        >
            {/* Header — the ONE header line (StCardHead): kind mark · name · type · ✕ */}
            <StCardHead className="muybridge-import-card__header"
                mark={<span className="muybridge-import-card__icon" style={showMedia ? { color: tint } : undefined}>
                    {mediaType === 'video' ? <IconVideo /> : mediaType === 'audio' ? <IconAudio /> : <IconMedia />}
                </span>}>
                <input
                    className="muybridge-import-card__label nodrag"
                    value={label}
                    onChange={(e) => { setLabel(e.target.value); (d as Record<string, unknown>).label = e.target.value; }}
                    placeholder="Name…"
                />
                {showMedia && <span className="muybridge-import-card__type" style={{ color: tint }}>{port.label}</span>}
                {d.onDelete && (
                    <button className="muybridge-import-card__del nodrag" onClick={(e) => { e.stopPropagation(); d.onDelete!(); }} title="Remove">✕</button>
                )}
            </StCardHead>

            {/* Media area — drop / browse. The card ALWAYS renders its handles (below),
                whatever the media state, so a cable written the moment the card is born
                points at a port that ALREADY exists. Body shows the loading/failed
                placeholder while there is no media (t_ae17bfe7). */}
            <CardMedia
                className={`muybridge-import-card__body${isDragOver ? ' is-dragover' : ''}${showMedia ? ' has-media' : ''}${!showMedia && d.mediaKey ? ' is-loading' : ''}`}
                kind={!showMedia ? 'image' : mediaType === 'video' && !posterOnly ? 'video' : mediaType === 'audio' ? 'audio' : 'image'}
                src={showMedia ? imageUrl : null}
                shape={shape}
                live
                mediaClassName="muybridge-import-card__media"
                alt={label}
                onMediaError={handleImgError}
                // Owner rule (the owner, 2026-10-24): ONE click on a filled card = SELECT only — React Flow
                // selects the node; NOTHING opens. The full-screen viewer is reachable two ways: double-click
                // a CLIP/AUDIO card here, or the "View full resolution" button inside the Image editor.
                // (Empty card = file picker, unchanged.)
                onClick={() => {
                    if (!showMedia) { fileInputRef.current?.click(); return; }
                    // do nothing — let React Flow select the node
                }}
                onDoubleClick={(e) => {
                    if (!showMedia) return;
                    e.stopPropagation();
                    // Picture → Image editor (as before). Clip/audio → the viewer, so clips stay watchable.
                    if (mediaType === 'image') { void openEditor(); return; }
                    setShowPlayer(true);
                }}
                onDrop={onDrop}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                empty={d.mediaKey ? (
                    /* A durable key IS held (a generation result / Bin drop / exported frame) but the
                       thumb hasn't resolved (yet) or FAILED. The card keeps its port and says so —
                       never a silent blank, never a "drop media" prompt over media that exists in the Bin. */
                    <div className="muybridge-import-card__drop" role="status">
                        <span className="muybridge-import-card__drop-icon"><IconMedia /></span>
                        <span className="muybridge-import-card__drop-text">
                            {imgError ? 'Media in the Bin — thumbnail failed' : <LoadingLine text="Loading media…" />}
                        </span>
                        <span className="muybridge-import-card__drop-sub">the picture is still wired to its shot</span>
                    </div>
                ) : (
                    <div className="muybridge-import-card__drop">
                        <span className="muybridge-import-card__drop-icon"><IconMedia /></span>
                        <span className="muybridge-import-card__drop-text">Drop media or click to browse</span>
                        <span className="muybridge-import-card__drop-sub">image · clip · audio</span>
                    </div>
                )}
            >
                {/* t_b69416f6 — MOVE in the centre, CABLE on the sides, OVER THE PICTURE
                    ONLY (this card's image/video box). The frame (header name/picker,
                    the tool dial) is untouched. */}
                <CardZones />
                <input ref={fileInputRef} type="file" accept="image/*,video/*,audio/*" style={{ display: 'none' }}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
            </CardMedia>

            {/* ── Full shot-card parity (media is media) — handles ALWAYS MOUNTED ──
                Sides = GOLD sequence chain, wired MANUALLY by the user (an import never
                auto-joins the sequence). Bottom = modifier output anchor; the "+" command
                dial drops its cables from here, exactly like a shot card.

                ⚠️ TRAP (t_ae17bfe7): these handles used to render ONLY when `showMedia`
                (imageUrl && !imgError). The canvas auto-wire effect (MuybridgeNodeGraph
                ~:1124) creates the picture card AND its `image-out → pictures` edge in ONE
                pass, from a picture key with `imageUrl: null` — so React Flow error 008
                ("couldn't create edge for source handle id 'image-out'") fired, and a
                FAILED thumb (handleImgError → imageUrl null) left the card portless FOREVER
                with the red "2 Issues" badge. Ports must exist from mount: render them
                unconditionally and show a placeholder body while there is no media.
                NEVER re-wrap this block in `{showMedia && …}`. */}
            <>
                {/* ═══ t_f326192d — THE WHOLE CARD IS THE TARGET ═══
                    Drop a cable ANYWHERE on this card; the meaning comes from what is on
                    each end (muybridge-connect.resolveConnectionMeaning). */}
                {/* t_b69416f6: the long tooltips are retired — the one-word zone overlay
                    over the picture is the whole affordance now. No `title` here. */}
                <Handle type="target" position={Position.Top} id="in"
                    className="muybridge-rf-handle-hub muybridge-rf-handle-hub--in nodrag" />
                <Handle type="source" position={Position.Bottom} id="out"
                    className="muybridge-rf-handle-hub muybridge-rf-handle-hub--out nodrag" />
                {/* ponytail: audio is not a shot — it never joins the gold sequence
                    chain, so it gets the audio port on the right instead. PORT_BY_TYPE
                    already declared 'audio-out'; it was only being read for colour, so
                    SFX / Music results landed on canvas with no way out. */}
                {mediaType === 'audio' ? (
                    <Handle type="source" position={Position.Bottom} id={port.id}
                        title="Audio Out — connect to a Scene Audio node"
                        style={{ left: '50%' }}
                        className="muybridge-rf-handle muybridge-rf-handle--output muybridge-rf-handle--audio" />
                ) : (
                    <>
                <Handle type="target" position={Position.Left} id="sequence-in"
                    title="Sequence In — connect from previous shot's Sequence Out"
                    style={{ top: '50%' }}
                    className="muybridge-rf-handle muybridge-rf-handle--input" />
                <Handle type="source" position={Position.Right} id="sequence-out"
                    title="Sequence Out — connect to next shot's Sequence In"
                    style={{ top: '50%' }}
                    className="muybridge-rf-handle muybridge-rf-handle--output" />
                    </>
                )}
                {/* TOP = media input from a modifier above (e.g. a Coverage result).
                    Media, not sequence — never gold. */}
                <Handle type="target" position={Position.Top} id="image-in"
                    title="Media In — receives a modifier's output"
                    style={{ left: '75%' }}
                    className="muybridge-rf-handle muybridge-rf-handle--reframe" />
                {/* VISIBLE picture-out dot (2026-10-17: "you can't really see the little ball") — drag it
                    onto a shot's "first" or "last". Same blue dot as the storyboard picture cards. */}
                {mediaType !== 'audio' && (
                    <Handle type="source" position={Position.Bottom} id="image-out"
                        className="muybridge-card-imageout nodrag"
                        title="Picture out — drag onto a shot's first or last" />
                )}
                {/* hidden top anchors so every dial tool lands cleanly (prompt/frame), same as a shot card */}
                <Handle type="target" position={Position.Top} id="prompt-in"
                    style={{ top: 0, left: '50%', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} />
                <Handle type="target" position={Position.Top} id="frame-in"
                    style={{ top: 0, left: '50%', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} />
                {/* audio carries no image tools, so no dial for audio imports */}
                {mediaType !== 'audio' && (
                    <CommandDialHub
                        nodeId={id}
                        cardType={mediaType === 'video' ? 'clip' : 'still'}
                        onAddModifier={d.onAddModifier}
                        open={toolsOpen}
                        setOpen={setToolsOpen}
                    />
                )}
            </>
        </StCard>

        {/* The SAME viewer the Bin uses (name, resolution badge, Loupe, Download, arrows).
            Opened by DOUBLE-CLICK on a clip/audio card, and by the Image editor's
            "View full resolution" button. Image/video go through BinQuickLook for
            consistency; audio (no visual) keeps a minimal player.
            Z-INDEX: BinQuickLook portals to <body> and `.bin-ql-overlay` was z 9999 (now --z-modal + 1000 = 11000, bin-viewer-top), but the
            editor overlay (`.iel-backdrop`) is 10000 — so while the editor is open we pass
            `overlayZIndex={11000}` (optional prop) to lift the viewer above it. With no editor
            open we pass nothing, so the viewer keeps its natural 9999 and every other
            BinQuickLook caller is untouched. */}
        {showPlayer && showMedia && mediaType !== 'audio' && (
            <BinQuickLook
                assets={[{
                    id,
                    label,
                    // While the real clip lazy-loads, show the poster thumb as a still
                    imageUrl: mediaType === 'video' ? (posterOnly && !fullUrl ? imageUrl : null) : playerUrl,
                    videoUrl: mediaType === 'video' && (!posterOnly || fullUrl) ? playerUrl : null,
                    typeBadge: mediaType === 'video' ? 'Clip' : 'Still',
                } as BinQuickLookAsset]}
                startIndex={0}
                onClose={() => setShowPlayer(false)}
                onDownload={handleDownload}
                overlayZIndex={editSrc ? 11000 : undefined}
            />
        )}
        {/* Image editor — NO wrapper of our own. ImageEditor → ImageEditLightbox already
            portals to <body> and paints its own full-screen `.iel-backdrop` (fixed, z 10000)
            plus its own Escape/onClose contract. Wrapping it in a second fixed overlay
            (`.muybridge-crop-overlay.muybridge-edit-overlay`, rgba(0,0,0,.82)) painted a
            doubled black dimmer and collapsed to a 2px "line" behind the editor
            (bug t_cd8b3bd3). One layer, owned by the editor. */}
        {editSrc && (
            <ImageEditor sourceUrl={editSrc} label={label} context="muybridge"
                onViewFull={() => setShowPlayer(true)}
                onResult={(u, m) => { void handleEditorResult(u, m); }} onClose={() => setEditSrc(null)} />
        )}
        {showPlayer && showMedia && mediaType === 'audio' && createPortal(
            <div
                onClick={() => setShowPlayer(false)}
                role="dialog"
                style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.88)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
            >
                <div onClick={(e) => e.stopPropagation()} style={{ position: 'relative', padding: '40px 32px', background: 'var(--mbx-import-modal)', minWidth: 360, borderRadius: 12 }}>
                    <div style={{ color: '#dce8f5', fontSize: 14, marginBottom: 14, textAlign: 'center' }}>{label}</div>
                    <audio src={playerUrl!} controls autoPlay style={{ width: '100%' }} />
                </div>
            </div>,
            document.body,
        )}
        </>
    );
});

/** LIGHT BOX (light-size round 2): a sound file = header + the slim sound row; a picture/video = header + the frame
 *  (its key's W×H on the record, else the film's shape — the same inputs as `useMediaAspect` above). */
export default withLightBox(MuybridgeImportNode, ({ data, filmAspect }) => data.mediaType === 'audio'
    ? { w: CARD_W, rows: HEAD_H + SOUND_ROW_H }
    : { w: CARD_W, rows: HEAD_H, frame: { url: dataStr(data.imageUrl), key: dataStr(data.mediaKey), asked: (filmAspect || '16:9').replace(':', ' / ') } });
