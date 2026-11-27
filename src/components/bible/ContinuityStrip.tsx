/* ═══════════════════════════════════════════════════════════════
   ContinuityStrip — attribute-over-time keyframe timeline for a
   character/location detail card.

   Renders the entity's looks as LANES (wardrobe / makeup / hair /
   state) across the FULL film sequence (Sc1…ScN). Each value BLOCK
   spans the scenes it persists across; a new block == a real change
   == a KEYFRAME ◆. Click a keyframe → the robust image workstation
   (ImageEditLightbox — the same popup MuyBridge uses: expand,
   recreate, regenerate, mask, pick) opens seeded with that look's
   prompt. A prop lane (Model B TrackedProp) shows a prop travelling
   between characters across scenes.

   Data source (today): the entity's existing `looks[]` (each pinned to
   a sceneId, carrying wardrobe/makeup/hair/emotional). Lane blocks are
   derived deterministically. The authored ContinuityStrip schema
   (agents/types.ts) is the migration target.

   PIPELINE: the workstation reuses ImageEditLightbox (shared component,
   src/components/). Durable look-img: MediaKeys + the new Wardrobe bin
   category are Phase 4 (coordinated with vpbdev's Bin lane). Until a
   keyframe has an image, the workstation opens on a placeholder canvas.
   ═══════════════════════════════════════════════════════════════ */
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type { ContinuityLaneKind } from '@/lib/agents/types';
import { ImageEditor } from '@/components/ImageEditor';
import { appToast } from '@/hooks/use-app-toast';
import {
    ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator,
    ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent,
} from '@/components/ui/context-menu';
import {
    DEPT_LABEL, normalizeBoard, wearTimeline, wear, splitScene, addLook, lookAt, sceneOfKey, slotOfKey, slotKey, slotLetter,
    type DeptBoard, type DeptKind, type DeptColumn,
} from '@/lib/department-board';

export interface StripLook {
    id: string;
    name: string;
    imageUrl?: string;
    sceneId?: string;
    wardrobe?: string;
    makeup?: string;
    hair?: string;
    emotional?: string;
}

interface SceneRef { id: string; label: string }

interface Baseline { wardrobe?: string; makeup?: string; hair?: string }

/** A prop tracked across scenes (Model B). Shows the prop's state per scene. */
export interface StripProp {
    id: string;
    name: string;
    /** per-scene state note, keyed by sceneId (from the prop's own stateKeyframes) */
    byScene: Record<string, { note?: string }>;
}

interface ContinuityStripProps {
    entityName: string;
    /** color for this entity's "held-by" prop pip (character accent). */
    entityColor?: string;
    looks: StripLook[] | undefined;
    scenes: SceneRef[] | undefined;
    baseline?: Baseline;
    /** props to show travelling across the sequence (optional). */
    props?: StripProp[];
    /** Optional Form lane blocks (e.g. 2D illustration → physical human) — not derived from looks fields. */
    formLane?: Array<{ startCol: number; span: number; value: string; changed?: boolean; sceneId?: string }>;
    /** Fired when a look image is produced/edited in the workstation (durable-save hook). */
    onLookImage?: (sceneId: string | undefined, lane: ContinuityLaneKind, newImageUrl: string) => void;
    /** Optional: build the image-tool briefing panel for a given lane+scene (entity identity). */
    buildContextPanel?: (lane: ContinuityLaneKind, sceneLabel?: string) => { title: string; fields: Array<{ label: string; value: string }>; promptBase?: string; refs?: Array<{ mediaKey: string; label: string }> } | undefined;
    /** v1.12: story day per column (from the scene headings' story-day tags). */
    storyDays?: (string | undefined)[];
    /** v1.12: the writer's Wardrobe/Makeup marks for this character, per column index. */
    deptMarks?: Map<number, { wardrobe: string[]; makeup: string[] }>;
    /** v1.12: the Wardrobe / Makeup row names open that department's desk. */
    onOpenDept?: (dept: 'wardrobe' | 'makeup') => void;
    /** v1.13: the department desks' boards — the Wardrobe/Makeup rows become the LOOK timeline. */
    deptBoards?: Partial<Record<DeptKind, DeptBoard>>;
    /** what the card already says, so a board first touched from the strip starts like the desk would */
    deptSeed?: Partial<Record<DeptKind, string>>;
    /** save a board changed from the strip (right-click → Wears / Split for montage / Clear) */
    onDeptBoard?: (dept: DeptKind, next: DeptBoard) => void;
}

const LANES: { kind: ContinuityLaneKind; label: string; field: keyof StripLook }[] = [
    { kind: 'wardrobe', label: 'Wardrobe', field: 'wardrobe' },
    { kind: 'makeup', label: 'Makeup / FX', field: 'makeup' },
    { kind: 'hair', label: 'Hair', field: 'hair' },
    { kind: 'state', label: 'State / Mood', field: 'emotional' },
];

// 1×1 transparent PNG — placeholder canvas when a keyframe has no image yet,
// so the robust workstation can still open and generate the first look.
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

interface Block {
    /** v1.12: this block shows a mark the writer made in the script */
    fromScript?: boolean;
    key: string;
    laneKind: ContinuityLaneKind;
    startCol: number;
    span: number;
    value: string;
    changed: boolean;
    sceneId?: string;
    imageUrl?: string;
}

export default function ContinuityStrip({
    entityName, looks, scenes, baseline, props, formLane, onLookImage, buildContextPanel,
    storyDays, deptMarks, onOpenDept, deptBoards, deptSeed, onDeptBoard,
}: ContinuityStripProps) {
    const [ws, setWs] = useState<
        { title: string; prompt: string; sceneId?: string; lane: ContinuityLaneKind; imageUrl: string; sceneLabel?: string } | null
    >(null);

    // Full film sequence = the timeline, always.
    const cols = useMemo<SceneRef[]>(() => scenes || [], [scenes]);

    /* ── v1.13 look timeline: the desks' boards, and their ★ pictures ── */
    const timelineOn = !!onDeptBoard;
    const boards = useMemo(() => ({
        wardrobe: normalizeBoard(deptBoards?.wardrobe, deptSeed?.wardrobe),
        makeup: normalizeBoard(deptBoards?.makeup, deptSeed?.makeup),
    }), [deptBoards, deptSeed]);
    const pickKeys = useMemo(() => {
        const ks: string[] = [];
        for (const d of ['wardrobe', 'makeup'] as DeptKind[]) for (const c of boards[d].columns) {
            const it = c.items.find((i) => i.id === c.pickedItemId);
            if (it?.mediaKey) ks.push(it.mediaKey);
        }
        return ks;
    }, [boards]);
    const [pickUrls, setPickUrls] = useState<Record<string, string | null>>({});
    const pickSig = pickKeys.join('|');
    useEffect(() => {
        const missing = pickKeys.filter((k) => !(k in pickUrls));
        if (!missing.length) return;
        let alive = true;
        void import('@/lib/media-url-cache').then(({ resolveMediaUrls }) => resolveMediaUrls(missing)).then((m) => {
            if (!alive) return;
            setPickUrls((p) => { const n = { ...p }; for (const k of missing) n[k] = m.get(k) ?? null; return n; });
        }).catch((err) => appToast.error('The look pictures on the continuity strip could not be loaded.', String(err), 'Continuity strip'));
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pickSig]);
    const pickUrl = (look?: DeptColumn) => {
        const it = look?.items.find((i) => i.id === look.pickedItemId);
        return it?.mediaKey ? pickUrls[it.mediaKey] ?? undefined : undefined;
    };
    const [ctx, setCtx] = useState<{ dept: DeptKind; key: string } | null>(null);

    const lanes = useMemo(() => {
        const lookByScene = new Map<string, StripLook>();
        (looks || []).forEach(l => { if (l.sceneId) lookByScene.set(l.sceneId, l); });

        return LANES.map(lane => {
            const blocks: Block[] = [];
            let cur: Block | null = null;
            cols.forEach((sc, i) => {
                const look = lookByScene.get(sc.id);
                const marked = lane.kind === 'wardrobe' ? deptMarks?.get(i)?.wardrobe : lane.kind === 'makeup' ? deptMarks?.get(i)?.makeup : undefined;
                const typed = (look?.[lane.field] as string | undefined)?.trim();
                // The writer's own script marks show in their scene (typed values are never overwritten).
                const raw = [typed, ...(marked ?? []).filter((m) => !typed?.toLowerCase().includes(m.toLowerCase()))].filter(Boolean).join(' · ') || undefined;
                const base = (baseline?.[lane.field as keyof Baseline] as string | undefined)?.trim();
                const value = raw || base || '';
                const prevValue = cur?.value ?? '\u0000';
                if (!cur || value !== prevValue) {
                    const changed = !!raw && value !== (cur?.value ?? '');
                    cur = {
                        fromScript: !!marked?.length,
                        key: `${lane.kind}-${sc.id}`,
                        laneKind: lane.kind,
                        startCol: i + 1,
                        span: 1,
                        value: value || '—',
                        changed,
                        sceneId: sc.id,
                        imageUrl: look?.imageUrl,
                    };
                    blocks.push(cur);
                } else {
                    cur.span += 1;
                }
            });
            return { ...lane, blocks };
        });
    }, [cols, looks, baseline, deptMarks]);

    /* v1.13.1: with the look timeline on, the strip shows only what the departments dress: Wardrobe and
       Makeup & Hair. Hair lives inside Makeup & Hair; State / Mood is acting, not a look, so it's hidden
       here (its saved notes are kept, nothing is deleted). */
    const shownLanes = timelineOn
        ? lanes.filter((l) => l.kind === 'wardrobe' || l.kind === 'makeup').map((l) => (l.kind === 'makeup' ? { ...l, label: 'Makeup & Hair' } : l))
        : lanes;

    if (cols.length === 0) {
        return (
            <div className="csx-empty">
                No screenplay scenes yet — import or write the script, then run Deep Extraction to build {entityName}&apos;s continuity across the film.
            </div>
        );
    }

    const gridCols = `120px repeat(${cols.length}, minmax(0,1fr))`;

    const openWs = (b: Block, laneLabel: string) => {
        const sceneLabel = cols.find(s => s.id === b.sceneId)?.label || '';
        const cleanScene = sceneLabel.replace(/^Sc\.\d+\s*·?\s*/, '');
        const seed = `${entityName}, ${laneLabel.toLowerCase()}: ${b.value} — ${cleanScene}`;
        setWs({
            title: `${entityName} · ${laneLabel} · ${sceneLabel}`,
            prompt: seed,
            sceneId: b.sceneId,
            lane: b.laneKind,
            imageUrl: b.imageUrl || BLANK_PNG,
            sceneLabel: cleanScene,
        });
    };

    /* ── v1.13: the LOOK timeline row (Wardrobe / Makeup) ── */
    const onLaneCtx = (e: React.MouseEvent, dept: DeptKind) => {
        const el = (e.target as HTMLElement).closest('[data-key],[data-start]') as HTMLElement | null;
        if (!el) { e.preventDefault(); return; }
        let key = el.dataset.key;
        if (!key) {
            const r = el.getBoundingClientRect();
            const start = Number(el.dataset.start), span = Number(el.dataset.span);
            const i = start + Math.max(0, Math.min(span - 1, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * span)));
            key = cols[i]?.id;
            if (key && (boards[dept].splits?.[key] ?? 0) >= 2) key = slotKey(key, 0);
        }
        if (!key) { e.preventDefault(); return; }
        setCtx({ dept, key });
    };

    const lookMenu = () => {
        if (!ctx || !onDeptBoard) return null;
        const b = boards[ctx.dept];
        const save = (next: DeptBoard) => onDeptBoard(ctx.dept, next);
        const sceneId = sceneOfKey(ctx.key);
        const idx = cols.findIndex((c) => c.id === sceneId);
        const slot = slotOfKey(ctx.key);
        const split = b.splits?.[sceneId] ?? 0;
        const cur = lookAt(b, ctx.key);
        const looks = b.columns.filter((c) => c.kind === 'look');
        return (
            <ContextMenuContent>
                <ContextMenuLabel className="csx-mlabel">Sc {idx + 1}{slot !== null ? slotLetter(slot) : ''} · {DEPT_LABEL[ctx.dept]}{storyDays?.[idx] ? ` · ${storyDays[idx]}` : ''}</ContextMenuLabel>
                <ContextMenuSub>
                    <ContextMenuSubTrigger>Wears</ContextMenuSubTrigger>
                    <ContextMenuSubContent>
                        {looks.map((l) => (
                            <ContextMenuItem key={l.id} onSelect={() => save(wear(b, l.id, [ctx.key]))}>
                                <span className="csx-mdot" style={{ background: l.color }} />{l.name}
                                {cur?.id === l.id && <span className="csx-mcheck">✓</span>}
                            </ContextMenuItem>
                        ))}
                        {looks.length > 0 && <ContextMenuSeparator />}
                        <ContextMenuItem onSelect={() => {
                            const nb = addLook(b);
                            const nl = nb.columns.filter((c) => c.kind === 'look').at(-1);
                            if (nl) save(wear(nb, nl.id, [ctx.key]));
                        }}>＋ New look</ContextMenuItem>
                    </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuSub>
                    <ContextMenuSubTrigger>{split ? 'Montage shots' : 'Split for montage'}</ContextMenuSubTrigger>
                    <ContextMenuSubContent>
                        {[2, 3, 4, 5, 6].map((n) => (
                            <ContextMenuItem key={n} onSelect={() => save(splitScene(b, sceneId, n))}>
                                {n} shots <span className="csx-mhint">{Array.from({ length: n }, (_, i) => slotLetter(i)).join(' ')}</span>
                                {split === n && <span className="csx-mcheck">✓</span>}
                            </ContextMenuItem>
                        ))}
                        {split > 0 && (<>
                            <ContextMenuSeparator />
                            <ContextMenuItem onSelect={() => save(splitScene(b, sceneId, 1))}>Join back into one scene</ContextMenuItem>
                        </>)}
                    </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => onOpenDept?.(ctx.dept)}>Open the {DEPT_LABEL[ctx.dept]} desk</ContextMenuItem>
                {cur && <ContextMenuItem onSelect={() => save(wear(b, null, [ctx.key]))}>Clear the look here</ContextMenuItem>}
            </ContextMenuContent>
        );
    };

    const renderLookRow = (dept: DeptKind, laneBlocks: Block[]) => {
        const b = boards[dept];
        const cells = wearTimeline(b, cols.map((c) => c.id));
        const colById = new Map(b.columns.map((c) => [c.id, c]));
        /** what the card / script already says at a column: typed values and the writer's pink marks */
        const noteAt = (i: number) => {
            const bl = laneBlocks.find((x) => i + 1 >= x.startCol && i + 1 < x.startCol + x.span);
            return bl && bl.value !== '—' && (bl.startCol === i + 1 || bl.fromScript) ? bl : undefined;
        };
        type Seg = { start: number; span: number; lookId?: string; slots?: { key: string; lookId?: string }[]; note?: Block };
        const segs: Seg[] = [];
        cells.forEach((c, i) => {
            const last = segs[segs.length - 1];
            if (c.slots) { segs.push({ start: i, span: 1, slots: c.slots }); return; }
            if (last && !last.slots && last.lookId && last.lookId === c.lookId) { last.span += 1; return; }
            // empty scenes in a row merge into one quiet lane (a scene with a pink script mark stands alone)
            const pink = !c.lookId ? noteAt(i) : undefined;
            const scriptNote = pink?.fromScript ? pink : undefined;
            if (!c.lookId && !scriptNote && last && !last.slots && !last.lookId && !last.note) { last.span += 1; return; }
            segs.push({ start: i, span: 1, lookId: c.lookId, note: scriptNote });
        });
        const dayRange = (a: number, n: number) => [...new Set(Array.from({ length: n }, (_, k) => storyDays?.[a + k]).filter(Boolean))].join(' → ');
        let prevLook: string | undefined;
        const out = segs.map((s) => {
            const gridColumn = `${s.start + 1} / span ${s.span}`;
            if (s.slots) {
                const first = s.slots[0]?.lookId;
                const changed = !!first && !!prevLook && first !== prevLook;
                prevLook = s.slots.at(-1)?.lookId ?? prevLook;
                return (
                    <div key={`m-${s.start}`} className="csx-lk-mont" style={{ gridColumn }} data-start={s.start} data-span={1}>
                        {changed && <span className="csx-lk-kf" title="The look changes here" />}
                        {s.slots.map((sl, k) => {
                            const l = sl.lookId ? colById.get(sl.lookId) : undefined;
                            const th = pickUrl(l);
                            return (
                                <div key={sl.key} data-key={sl.key} className={`csx-lk-slot${l ? '' : ' empty'}`}
                                    style={l?.color ? ({ '--look': l.color } as React.CSSProperties) : undefined}
                                    title={`Sc ${s.start + 1}${slotLetter(k)} (montage shot) · ${l?.name ?? 'no look yet'} — right-click to change`}>
                                    {th && <img src={th} alt="" />}
                                    <span>{slotLetter(k)}</span>
                                </div>
                            );
                        })}
                    </div>
                );
            }
            const look = s.lookId ? colById.get(s.lookId) : undefined;
            if (!look) {
                const note = s.note;
                return (
                    <div key={`e-${s.start}`} className={`csx-lk csx-lk--empty${note ? '' : ' quiet'}`} style={{ gridColumn }} data-start={s.start} data-span={s.span}
                        title={`${note ? `Marked in the script: ${note.value}\n` : ''}No look chosen here yet — right-click a scene → Wears`}>
                        {note ? <span className="csx-lk-note pink">{note.value}</span> : <span className="csx-lk-hint">right-click to choose a look</span>}
                    </div>
                );
            }
            const changed = !!prevLook && prevLook !== look.id;
            prevLook = look.id;
            const th = pickUrl(look);
            const marks = [...new Set(Array.from({ length: s.span }, (_, k) => noteAt(s.start + k)).filter((n) => n?.fromScript).map((n) => n!.value))].join(' · ');
            const range = s.span > 1 ? `Sc ${s.start + 1}–${s.start + s.span}` : `Sc ${s.start + 1}`;
            const days = dayRange(s.start, s.span);
            return (
                <div key={`l-${s.start}`} className={`csx-lk${changed ? ' csx-lk--chg' : ''}${th ? '' : ' csx-lk--nopick'}`}
                    style={{ gridColumn, '--look': look.color } as React.CSSProperties} data-start={s.start} data-span={s.span}
                    onClick={() => onOpenDept?.(dept)}
                    title={`${look.name} · ${range}${days ? ` · ${days}` : ''}${marks ? `\nMarked in the script: ${marks}` : ''}${th ? '' : '\nNo ★ picture picked yet'}\nClick to open the desk · right-click to change`}>
                    {changed && <span className="csx-lk-kf" title="The look changes here" />}
                    {th ? <img className="csx-lk-th" src={th} alt="" /> : <span className="csx-lk-th csx-lk-th--none" title="No ★ picture picked yet">★</span>}
                    <span className="csx-lk-tx"><b>{look.name}</b><i>{range}{days ? ` · ${days}` : ''}{marks && <em> · {marks}</em>}</i></span>
                </div>
            );
        });
        return (
            <ContextMenu>
                <ContextMenuTrigger asChild>
                    <div className="csx-lanerow csx-lookrow" style={{ gridColumn: `2 / span ${cols.length}` }} onContextMenu={(e) => onLaneCtx(e, dept)}>
                        <div className="csx-track" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0,1fr))` }}>{out}</div>
                    </div>
                </ContextMenuTrigger>
                {lookMenu()}
            </ContextMenu>
        );
    };

    return (
        <div className="csx" onWheel={e => e.stopPropagation()}>
            <div className="csx-head">{timelineOn
                ? 'Continuity strip · each colour is a look · ◆ the look changes · right-click a scene to choose what is worn'
                : 'Continuity strip · each keyframe ◆ is a change — click one to create its look'}</div>

            <div className="csx-grid" style={{ gridTemplateColumns: gridCols }}>
                <div className="csx-corner" />
                {cols.map((s, i) => (
                    <div key={s.id} className="csx-scenehead">
                        <div className="csx-sc">Sc {i + 1}</div>
                        <div className="csx-loc" title={s.label}>{s.label.replace(/^Sc\.\d+\s*·?\s*/, '')}</div>
                    </div>
                ))}

                {/* v1.12 Story day row — the day in the STORY each scene happens (from the script) */}
                {storyDays && storyDays.some(Boolean) && (
                    <React.Fragment>
                        <div className="csx-lanelabel" title="The day in the story each scene happens on (right-click a scene heading in the script → Story day)">Story day</div>
                        {cols.map((s, i) => (
                            <div key={`day-${s.id}`} className="csx-day" style={{ gridColumn: `${i + 2} / span 1` }}>
                                {storyDays[i] ? <span title={storyDays[i]}>{storyDays[i]}</span> : <span className="csx-day--none">—</span>}
                            </div>
                        ))}
                    </React.Fragment>
                )}

                {/* FORM lane — e.g. 2D illustration → physical human (authored, not looks-derived) */}
                {formLane && formLane.length > 0 && (
                    <React.Fragment>
                        <div className="csx-lanelabel">Form</div>
                        <div className="csx-lanerow" style={{ gridColumn: `2 / span ${cols.length}` }}>
                            <div className="csx-track" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0,1fr))` }}>
                                {formLane.map((b, i) => (
                                    <div
                                        key={`form-${i}`}
                                        className={`csx-blk${b.changed ? ' csx-kf' : ' csx-hold'}`}
                                        style={{ gridColumn: `${b.startCol} / span ${b.span}` }}
                                        onClick={b.changed ? () => openWs({ key: `form-${i}`, laneKind: 'form', startCol: b.startCol, span: b.span, value: b.value, changed: true, sceneId: b.sceneId }, 'Form') : undefined}
                                        title={b.value}
                                    >
                                        <span className="csx-lbl">{b.value}</span>
                                        {b.changed && <span className="csx-pip" />}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </React.Fragment>
                )}

                {shownLanes.map(lane => (
                    <React.Fragment key={lane.kind}>
                        <div className="csx-lanelabel">
                            {onOpenDept && (lane.kind === 'wardrobe' || lane.kind === 'makeup') ? (
                                <button className="csx-dept" onClick={() => onOpenDept(lane.kind === 'wardrobe' ? 'wardrobe' : 'makeup')}
                                    title={`Open the ${lane.kind === 'wardrobe' ? 'Wardrobe' : 'Makeup & Hair'} desk for ${entityName}`}>
                                    {lane.label}<span>Open desk ↗</span>
                                </button>
                            ) : lane.label}
                        </div>
                        {timelineOn && (lane.kind === 'wardrobe' || lane.kind === 'makeup') ? renderLookRow(lane.kind === 'wardrobe' ? 'wardrobe' : 'makeup', lane.blocks) : (
                        <div className="csx-lanerow" style={{ gridColumn: `2 / span ${cols.length}` }}>
                            <div className="csx-track" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0,1fr))` }}>
                                {lane.blocks.map(b => (
                                    <div
                                        key={b.key}
                                        className={`csx-blk${b.changed ? ' csx-kf' : ' csx-hold'}${b.fromScript ? ' csx-fromscript' : ''}`}
                                        style={{ gridColumn: `${b.startCol} / span ${b.span}` }}
                                        onClick={b.changed ? () => openWs(b, lane.label) : undefined}
                                        title={b.changed ? `${b.value} — click to create this look` : `${b.value} (holds)`}
                                    >
                                        <span className="csx-lbl">{b.value}</span>
                                        {b.changed && <span className={`csx-pip${b.imageUrl ? ' done' : ''}`} />}
                                    </div>
                                ))}
                            </div>
                        </div>
                        )}
                    </React.Fragment>
                ))}

                {/* PROP lanes — Model B tracked props with their own state timeline */}
                {(props || []).map(prop => (
                    <React.Fragment key={prop.id}>
                        <div className="csx-lanelabel csx-proplabel">{prop.name}</div>
                        <div className="csx-lanerow csx-proprow" style={{ gridColumn: `2 / span ${cols.length}` }}>
                            <div className="csx-track" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0,1fr))` }}>
                                {cols.map((s, i) => {
                                    const cell = prop.byScene[s.id];
                                    return (
                                        <div key={s.id} className="csx-propcell" style={{ gridColumn: `${i + 1} / span 1` }}>
                                            {cell?.note && <span className="csx-propnote">{cell.note}</span>}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </React.Fragment>
                ))}
            </div>

            <div className="csx-legend">
                {timelineOn && <span><i className="csx-lg-look" /> a look (its ★ picture) · <b className="csx-lg-chg">◆</b> the look changes</span>}
                {(!timelineOn || (formLane && formLane.length > 0)) && (<>
                <span><i className="csx-lg-kf" /> ◆ keyframe (click to create look)</span>
                <span><i className="csx-lg-hold" /> holds (no change)</span>
                <span><i className="csx-lg-done" /> image made</span>
                </>)}
            </div>

            {/* Look Workstation — the SAME image tool MuyBridge uses (ImageEditor, context=bible) */}
            {ws && (
                <ImageEditor
                    sourceUrl={ws.imageUrl === BLANK_PNG ? '' : ws.imageUrl}
                    context="bible"
                    label={ws.title}
                    initialPrompt={ws.prompt}
                    initialMode="describe"
                    contextPanel={buildContextPanel?.(ws.lane, ws.sceneLabel)}
                    onResult={(newUrl) => { onLookImage?.(ws.sceneId, ws.lane, newUrl); }}
                    onClose={() => setWs(null)}
                />
            )}
        </div>
    );
}
