'use client';
import { askConfirm } from '@/components/ui/confirm-host';

/* ═══════════════════════════════════════════════════════════════
   Department Desk (v1.12) — Wardrobe / Makeup & Hair for one character.
   A desk like the costume department's wall: a column per LOOK plus an
   Inspiration column; pin pictures, notes, script lines and links; star
   the director's pick; compare 2–3 pictures side by side; double-click a
   picture to work on it in the image editor (slim drawer on the right).

   - Saved on the character (BibleEntity.departments[dept]); pictures are
     stored durably (putMediaToBin → MediaKey), never a blob: URL.
   - The pick becomes a character LOOK (bound to the look's first scene):
     the continuity strip and shot generation already use looks.
   - Nothing fails silently: every failed save/paste/drop goes to the bell.
   ═══════════════════════════════════════════════════════════════ */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { ImageEditor } from '@/components/ImageEditor';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { mentions, sceneIndexPerLine, type SceneDeptMarks } from '@/lib/character-breakdown';
import {
    DEPT_LABEL, normalizeBoard, makeItem, addItem, moveItem, updateItem, removeItem, togglePick, addLook,
    removeLook, renameColumn, toggleScene, setThinking, pickedCount, findItem, linkTitle, isImageAddress,
    wear, lookAt, keysOfScene, sceneOfKey, slotOfKey, slotLetter,
    type DeptBoard, type DeptKind, type DeptItem, type DeptColumn,
} from '@/lib/department-board';
import './DepartmentDesk.css';

const SOURCE = 'Department desk';
const ITEM_MIME = 'application/x-dept-item';
const QUOTE_MIME = 'application/x-dept-quote';
const BIN_MIME = 'application/x-bin-asset';

export interface DepartmentDeskProps {
    entityId: string;
    name: string;
    dept: DeptKind;
    onDeptChange: (d: DeptKind) => void;
    onClose: () => void;
    /** continuity-strip scenes (sc1, sc2…) */
    scenes: { id: string; label: string }[];
    storyDays: (string | undefined)[];
    /** scene indexes the character is in */
    presence: number[];
    marks: Map<number, SceneDeptMarks>;
    lines: ScreenplayLine[];
    /** What the card already says, to seed Look 1 */
    seed: Partial<Record<DeptKind, string>>;
    /** Image-tool briefing for this character */
    buildContextPanel?: (sceneLabel?: string) => { title: string; fields: Array<{ label: string; value: string }>; promptBase?: string; refs?: Array<{ mediaKey: string; label: string }> } | undefined;
}

/* Resolve durable picture keys to display URLs (re-resolves new keys only). */
function useMediaUrls(keys: string[]) {
    const [urls, setUrls] = useState<Record<string, string | null>>({});
    const sig = keys.slice().sort().join('|');
    useEffect(() => {
        const missing = keys.filter((k) => !(k in urls));
        if (missing.length === 0) return;
        let alive = true;
        void import('@/lib/media-url-cache').then(({ resolveMediaUrls }) => resolveMediaUrls(missing)).then((m) => {
            if (!alive) return;
            setUrls((prev) => {
                const next = { ...prev };
                for (const k of missing) next[k] = m.get(k) ?? null;
                return next;
            });
            const lost = missing.filter((k) => !m.get(k));
            if (lost.length) appToast.error(`${lost.length} picture${lost.length > 1 ? 's' : ''} on the desk could not be found.`, lost.join(', '), SOURCE);
        }).catch((err) => appToast.error('Pictures on the desk could not be loaded.', String(err), SOURCE));
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sig]);
    const remember = useCallback((key: string, url: string) => setUrls((p) => ({ ...p, [key]: url })), []);
    return { urls, remember };
}

export function DepartmentDesk(props: DepartmentDeskProps) {
    const { entityId, name, dept, onDeptChange, onClose, scenes, storyDays, presence, marks, lines, seed, buildContextPanel } = props;

    /* ── the board (saved on the character) ── */
    const saved = useProjectStore((s) => s.project?.bibleEntities?.find((e) => e.id === entityId)?.departments?.[dept]);
    const board = useMemo(() => normalizeBoard(saved, seed[dept]), [saved, seed, dept]);
    const boardRef = useRef(board);
    boardRef.current = board;

    const commit = useCallback((next: DeptBoard) => {
        boardRef.current = next;
        saveDeptBoard(entityId, dept, next);
    }, [entityId, dept]);
    const apply = useCallback((fn: (b: DeptBoard) => DeptBoard) => commit(fn(boardRef.current)), [commit]);

    // First open: save the seeded board so Look 1 exists for real.
    useEffect(() => { if (!saved) commit(board); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [entityId, dept]);

    /* ── pictures ── */
    const imageKeys = useMemo(() => board.columns.flatMap((c) => c.items).filter((i) => i.kind === 'image' && i.mediaKey).map((i) => i.mediaKey!), [board]);
    const { urls, remember } = useMediaUrls(imageKeys);

    const storePicture = useCallback(async (blob: Blob, label: string): Promise<string> => {
        if (!blob.type.startsWith('image/')) throw new Error(`Not a picture (${blob.type || 'unknown type'})`);
        const { putMediaToBin } = await import('@/lib/bin-media');
        const mediaKey = `dept-img:${entityId}:${dept}:${crypto.randomUUID().slice(0, 8)}`;
        await putMediaToBin(blob, {
            mediaKey, type: 'bible', label: `${name} · ${DEPT_LABEL[dept]} · ${label}`.slice(0, 120), entityId,
            tags: [name.trim().toLowerCase(), dept, 'department'],
        });
        const url = URL.createObjectURL(blob);
        const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
        setCachedMediaUrl(mediaKey, url);
        remember(mediaKey, url);
        return mediaKey;
    }, [entityId, dept, name, remember]);

    const pinBlob = useCallback(async (colId: string, blob: Blob, caption: string, beforeId?: string) => {
        try {
            const mediaKey = await storePicture(blob, caption);
            apply((b) => addItem(b, colId, makeItem('image', { mediaKey, caption })), );
            if (beforeId) apply((b) => { const last = b.columns.find((c) => c.id === colId)?.items.at(-1); return last ? moveItem(b, last.id, colId, beforeId) : b; });
        } catch (err) {
            appToast.error(`Couldn\u2019t pin \u201c${caption}\u201d.`, err instanceof Error ? err.message : String(err), SOURCE);
        }
    }, [storePicture, apply]);

    const pinUrl = useCallback(async (colId: string, url: string, beforeId?: string) => {
        const u = url.trim();
        if (isImageAddress(u)) {
            try {
                const res = await fetch(u);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                await pinBlob(colId, await res.blob(), linkTitle(u), beforeId);
                return;
            } catch (err) {
                appToast.error('That picture could not be downloaded, so it was pinned as a link.', `${u} — ${err instanceof Error ? err.message : String(err)}`, SOURCE);
            }
        }
        apply((b) => addItem(b, colId, makeItem('link', { url: u, caption: linkTitle(u) }), beforeId));
    }, [pinBlob, apply]);

    /* ── UI state ── */
    const [drawer, setDrawer] = useState<'script' | 'thinking' | null>(null);
    const [selected, setSelected] = useState<string[]>([]);
    const [comparing, setComparing] = useState(false);
    const [editingNote, setEditingNote] = useState<string | null>(null);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [overCol, setOverCol] = useState<string | null>(null);
    const hoverColRef = useRef<string | null>(null);
    const [edit, setEdit] = useState<{ colId: string; itemId?: string; url: string; caption: string; brief?: string } | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const fileColRef = useRef<string | null>(null);

    useEffect(() => { setSelected([]); setComparing(false); setEdit(null); }, [dept]);

    const firstLook = board.columns.find((c) => c.kind === 'look')?.id ?? board.columns[0].id;
    const targetCol = () => (hoverColRef.current && board.columns.some((c) => c.id === hoverColRef.current) ? hoverColRef.current : firstLook);

    /* ── paste: pictures, screenshots, links ── */
    useEffect(() => {
        const onPaste = (e: ClipboardEvent) => {
            if (edit) return;
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
            const col = targetCol();
            const files = [...(e.clipboardData?.files ?? [])];
            const text = e.clipboardData?.getData('text')?.trim();
            if (files.length) {
                e.preventDefault();
                for (const f of files) {
                    if (f.type.startsWith('image/')) void pinBlob(col, f, f.name && f.name !== 'image.png' ? f.name : 'pasted picture');
                    else appToast.error(`\u201c${f.name}\u201d isn\u2019t a picture. Only pictures, notes and links can be pinned for now.`, undefined, SOURCE);
                }
            } else if (text && /^https?:\/\/\S+$/.test(text)) {
                e.preventDefault();
                void pinUrl(col, text);
            } else if (text) {
                e.preventDefault();
                apply((b) => addItem(b, col, makeItem('note', { text: text.slice(0, 1000) })));
            }
        };
        document.addEventListener('paste', onPaste);
        return () => document.removeEventListener('paste', onPaste);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [edit, board, pinBlob, pinUrl, apply]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || edit || e.defaultPrevented) return;
            if (document.querySelector('[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"]')) return; // a menu on the desk closes first
            if (document.querySelector('.iel-backdrop')) return;           // the image editor is on top
            if (comparing) { e.preventDefault(); setComparing(false); return; }
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
            e.preventDefault(); // this Esc belongs to the desk — the card underneath must not close too
            onClose();
        };
        // capture phase: the card underneath stops key events from bubbling up to window
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [edit, comparing, onClose]);

    /* ── drops ── */
    const onDrop = useCallback((e: React.DragEvent, colId: string, beforeId?: string) => {
        e.preventDefault();
        e.stopPropagation();
        setOverCol(null);
        const dt = e.dataTransfer;
        const moved = dt.getData(ITEM_MIME);
        if (moved) { apply((b) => moveItem(b, moved, colId, beforeId)); return; }
        const quote = dt.getData(QUOTE_MIME);
        if (quote) {
            try { const q = JSON.parse(quote) as { text: string; sceneLabel: string }; apply((b) => addItem(b, colId, makeItem('quote', { text: q.text, sceneLabel: q.sceneLabel, wide: q.text.length > 40 }), beforeId)); }
            catch (err) { appToast.error('That script line could not be pinned.', String(err), SOURCE); }
            return;
        }
        const bin = dt.getData(BIN_MIME);
        if (bin) {
            try {
                const p = JSON.parse(bin) as { mediaKey?: string; imageUrl?: string; label?: string };
                if (p.mediaKey) apply((b) => addItem(b, colId, makeItem('image', { mediaKey: p.mediaKey, caption: p.label || 'from the Bin' }), beforeId));
                else if (p.imageUrl) void fetch(p.imageUrl).then((r) => r.blob()).then((bl) => pinBlob(colId, bl, p.label || 'from the Bin', beforeId));
            } catch (err) { appToast.error('That Bin item could not be pinned.', String(err), SOURCE); }
            return;
        }
        const files = [...dt.files];
        if (files.length) {
            for (const f of files) {
                if (f.type.startsWith('image/')) void pinBlob(colId, f, f.name, beforeId);
                else appToast.error(`\u201c${f.name}\u201d isn\u2019t a picture. Only pictures, notes and links can be pinned for now.`, undefined, SOURCE);
            }
            return;
        }
        const url = (dt.getData('text/uri-list') || dt.getData('text/plain')).split('\n').map((s) => s.trim()).find((s) => /^https?:\/\//.test(s));
        if (url) void pinUrl(colId, url, beforeId);
    }, [apply, pinBlob, pinUrl]);

    const dragOver = (e: React.DragEvent, colId: string) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = e.dataTransfer.types.includes(ITEM_MIME) ? 'move' : 'copy';
        if (overCol !== colId) setOverCol(colId);
    };

    /* ── selection / compare ── */
    const toggleSelect = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 3 ? s : [...s, id]));
    const selectedItems = selected.map((id) => findItem(board, id)).filter(Boolean) as { col: DeptColumn; item: DeptItem }[];

    /* ── image editor (slim drawer) ── */
    /** What a look already says (its notes, script lines, the scenes/days it's worn) → a starting prompt. */
    const lookBrief = (col: DeptColumn): string => {
        const words = col.items
            .filter((i) => (i.kind === 'note' || i.kind === 'quote') && i.text?.trim())
            .map((i) => i.text!.replace(/^From the card:\s*/i, '').trim())
            .filter(Boolean);
        const sceneIdxs = [...new Set(col.sceneIds.map((k) => scenes.findIndex((s) => s.id === sceneOfKey(k))).filter((i) => i >= 0))].sort((a, b) => a - b);
        const days = [...new Set(sceneIdxs.map((i) => storyDays[i]).filter(Boolean))];
        const where = sceneIdxs.map((i) => scenes[i]?.label.replace(/^Sc\.\d+\s*·?\s*/, '')).filter(Boolean);
        const parts = [
            `${name}, ${dept === 'wardrobe' ? 'wardrobe' : 'makeup and hair'}${col.kind === 'look' ? ` (${col.name})` : ''}`,
            words.length ? words.join('; ') : '',
            where.length ? `worn in: ${where.join(', ')}` : '',
            days.length ? `story ${days.length > 1 ? 'days' : 'day'}: ${days.join(', ')}` : '',
        ].filter(Boolean);
        return parts.join('. ') + '.';
    };
    const openEditor = (col: DeptColumn, item?: DeptItem) => {
        if (edit && edit.colId === col.id && edit.itemId === item?.id) { setEdit(null); return; }
        const url = item?.mediaKey ? urls[item.mediaKey] ?? '' : '';
        if (item && !url) { appToast.error('This picture isn\u2019t loaded yet, try again in a moment.', item.mediaKey, SOURCE); return; }
        setEdit({ colId: col.id, itemId: item?.id, url, caption: item?.caption || col.name, brief: item ? '' : lookBrief(col) });
    };
    const onEdited = useCallback(async (newUrl: string, meta?: { isSelection?: boolean }) => {
        if (!edit || meta?.isSelection) return;
        try {
            const blob = await fetch(newUrl).then((r) => r.blob());
            const caption = `${edit.caption.replace(/ · edit( \d+)?$/, '')} · edit`;
            const mediaKey = await storePicture(blob, caption);
            const b0 = boardRef.current;
            const col = b0.columns.find((c) => c.id === edit.colId) ?? b0.columns[0];
            const idx = edit.itemId ? col.items.findIndex((i) => i.id === edit.itemId) : -1;
            const before = idx >= 0 ? col.items[idx + 1]?.id : undefined;
            commit(addItem(b0, col.id, makeItem('image', { mediaKey, caption }), before));
            appToast.success(`New picture pinned to ${col.name}`);
        } catch (err) {
            appToast.error('The new picture could not be pinned to the desk.', err instanceof Error ? err.message : String(err), SOURCE);
        }
    }, [edit, storePicture, commit]);

    /* ── script drawer content ── */
    const scriptRows = useMemo(() => presence.map((si) => {
        const sc = scenes[si];
        const sceneLines = linesOfScene(lines, si);
        const said = sceneLines.find((l) => l.type !== 'scene-heading' && mentions(l.text, name));
        return { si, sc, day: storyDays[si], marks: marks.get(si), line: said?.text };
    }), [presence, scenes, lines, name, storyDays, marks]);

    const { picked, looks } = pickedCount(board);
    const sceneNo = (key: string) => scenes.findIndex((s) => s.id === sceneOfKey(key)) + 1;
    /** Every story day with its scenes, in film order ("Day 1" → [0,1,2]). */
    const dayGroups = useMemo(() => {
        const m = new Map<string, number[]>();
        storyDays.forEach((d, i) => { if (d && i < scenes.length) m.set(d, [...(m.get(d) ?? []), i]); });
        return [...m.entries()];
    }, [storyDays, scenes.length]);
    const keysOfIdx = (idxs: number[]) => idxs.flatMap((i) => keysOfScene(board, scenes[i].id));
    const wornAll = (col: DeptColumn, keys: string[]) => keys.length > 0 && keys.every((k) => col.sceneIds.includes(k));
    const lookName = (key: string) => lookAt(board, key)?.name;

    /* ── render ── */
    const desk = (
        <div className="dd-backdrop" onClick={onClose}>
            <div className="dd" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
                <div className="dd-top">
                    <span className="dd-dot" />
                    <b className="dd-name">{name}</b>
                    <div className="dd-seg" role="tablist">
                        {(['wardrobe', 'makeup'] as DeptKind[]).map((k) => (
                            <button key={k} role="tab" aria-selected={dept === k} className={dept === k ? 'on' : ''} onClick={() => onDeptChange(k)}>{DEPT_LABEL[k]}</button>
                        ))}
                    </div>
                    <span className="dd-sp" />
                    <button className="dd-tb" onClick={() => apply((b) => addItem(b, targetCol(), makeItem('note', { text: '' })))} title="Add a sticky note to the column under your mouse">＋ Note</button>
                    <button className="dd-tb" onClick={() => { fileColRef.current = targetCol(); fileRef.current?.click(); }} title="Add pictures from your computer (or a phone photo you saved)">＋ Picture</button>
                    <button className={`dd-tb${selected.length >= 2 ? ' hot' : ''}`} disabled={selected.length < 2} onClick={() => setComparing(true)} title="Tick 2–3 pictures (✓), then compare them side by side">Compare ({selected.length})</button>
                    <button className="dd-tb dd-x" onClick={onClose} title="Back to the card (Esc)">✕</button>
                </div>

                <div className="dd-body">
                    <div className="dd-rail">
                        <button className={drawer === 'script' ? 'on' : ''} onClick={() => setDrawer((d) => (d === 'script' ? null : 'script'))} title="From the script">📄</button>
                        <button className={drawer === 'thinking' ? 'on' : ''} onClick={() => setDrawer((d) => (d === 'thinking' ? null : 'thinking'))} title="The thinking: why, era, palette, research">✎</button>
                    </div>

                    <div className={`dd-drawer${drawer ? ' open' : ''}`}>
                        <div className="dd-drawer-in">
                            {drawer === 'script' && (<>
                                <div className="dd-ct">FROM THE SCRIPT · drag onto the desk</div>
                                {scriptRows.length === 0 && <div className="dd-empty">{name} isn&apos;t found in any scene yet.</div>}
                                {scriptRows.map((r) => {
                                    const label = `Sc ${r.si + 1}${r.day ? ` · ${r.day}` : ''}`;
                                    const deptMarks = dept === 'wardrobe' ? r.marks?.wardrobe : r.marks?.makeup;
                                    return (
                                        <div key={r.si} className="dd-sc">
                                            <div className="dd-sc-h"><b>Sc {r.si + 1}</b> {r.sc?.label.replace(/^Sc\.\d+\s*·?\s*/, '')}{r.day && <span className="dd-day">{r.day}</span>}</div>
                                            {(deptMarks ?? []).map((m) => (
                                                <div key={m} className="dd-q dd-q--mark" draggable onDragStart={(e) => e.dataTransfer.setData(QUOTE_MIME, JSON.stringify({ text: m, sceneLabel: label }))} title="Your mark in the script — drag onto a look">{m}</div>
                                            ))}
                                            {r.line && (
                                                <div className="dd-q" draggable onDragStart={(e) => e.dataTransfer.setData(QUOTE_MIME, JSON.stringify({ text: r.line, sceneLabel: label }))} title="Drag onto the desk">{r.line.length > 160 ? r.line.slice(0, 160) + '…' : r.line}</div>
                                            )}
                                        </div>
                                    );
                                })}
                            </>)}
                            {drawer === 'thinking' && (<>
                                <div className="dd-ct">THE THINKING</div>
                                <label className="dd-lbl">Why does {name} {dept === 'wardrobe' ? 'dress' : 'look'} like this?</label>
                                <textarea key={`why-${dept}`} className="dd-ta" defaultValue={board.why} onBlur={(e) => e.target.value !== board.why && apply((b) => setThinking(b, { why: e.target.value }))} />
                                <label className="dd-lbl">Era / world</label>
                                <input key={`era-${dept}`} className="dd-in" defaultValue={board.era} onBlur={(e) => e.target.value !== board.era && apply((b) => setThinking(b, { era: e.target.value }))} />
                                <label className="dd-lbl">Palette</label>
                                <div className="dd-pal">
                                    {board.palette.map((c, i) => (
                                        <button key={`${c}-${i}`} style={{ background: c }} title={`${c} — click to remove`} onClick={() => apply((b) => setThinking(b, { palette: b.palette.filter((_, j) => j !== i) }))} />
                                    ))}
                                    <label className="dd-pal-add" title="Add a colour">＋<input type="color" onChange={(e) => apply((b) => setThinking(b, { palette: [...b.palette, e.target.value].slice(0, 12) }))} /></label>
                                </div>
                                <label className="dd-lbl">Research / references</label>
                                <textarea key={`res-${dept}`} className="dd-ta dd-ta--sm" defaultValue={board.research} placeholder="films, photographers, periods, links…" onBlur={(e) => e.target.value !== board.research && apply((b) => setThinking(b, { research: e.target.value }))} />
                            </>)}
                        </div>
                    </div>

                    <div className="dd-desk">
                        {board.columns.map((col) => (
                            <div
                                key={col.id}
                                className={`dd-col${col.kind === 'inspiration' ? ' dd-col--insp' : ''}${overCol === col.id ? ' over' : ''}`}
                                style={col.color ? ({ '--look': col.color } as React.CSSProperties) : undefined}
                                onMouseEnter={() => { hoverColRef.current = col.id; }}
                                onDragOver={(e) => dragOver(e, col.id)}
                                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverCol(null); }}
                                onDrop={(e) => onDrop(e, col.id)}
                            >
                                <div className="dd-ch">
                                    {col.kind === 'look' && <span className="dd-look-dot" aria-hidden />}
                                    {renaming === col.id ? (
                                        <input autoFocus className="dd-rename" defaultValue={col.name}
                                            onBlur={(e) => { apply((b) => renameColumn(b, col.id, e.target.value)); setRenaming(null); }}
                                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }} />
                                    ) : (
                                        <b onDoubleClick={() => col.kind === 'look' && setRenaming(col.id)} title={col.kind === 'look' ? 'Double-click to rename' : undefined}>{col.name}</b>
                                    )}
                                    {col.kind === 'look' && (() => {
                                        const days = [...new Set([...new Set(col.sceneIds.map((k) => sceneNo(k) - 1))].sort((a, b) => a - b).map((i) => storyDays[i]).filter(Boolean) as string[])];
                                        return days.length > 0 && <span className="dd-day">{days.join(' · ')}</span>;
                                    })()}
                                    {col.kind === 'inspiration' && <span className="dd-sub">not a look yet</span>}
                                    {col.kind === 'look' && (
                                        <button className="dd-colx" title="Delete this look (its cards move to Inspiration, nothing is lost)" onClick={async () => {
                                            if (col.items.length === 0 || (await askConfirm({ message: `Delete ${col.name}? Its ${col.items.length} card(s) move to Inspiration.`, okLabel: 'Delete' }))) apply((b) => removeLook(b, col.id));
                                        }}>Delete</button>
                                    )}
                                </div>
                                {col.kind === 'look' && scenes.length > 0 && (
                                    <div className="dd-worn">
                                        <div className="dd-worn-h">Worn in{dayGroups.length > 0 && <span> · click a day to take all its scenes</span>}</div>
                                        {dayGroups.length > 0 && (
                                            <div className="dd-chips">
                                                {dayGroups.map(([day, idxs]) => {
                                                    const keys = keysOfIdx(idxs);
                                                    const on = wornAll(col, keys);
                                                    return (
                                                        <button key={day} className={`dd-chip dd-chip--day${on ? ' on' : ''}`}
                                                            title={on ? `Stop wearing ${col.name} on ${day}` : `Wear ${col.name} in every ${day} scene (Sc ${idxs.map((i) => i + 1).join(', ')})`}
                                                            onClick={() => apply((b) => wear(b, on ? null : col.id, keys))}>{day}</button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        <div className="dd-chips">
                                            {scenes.map((s, i) => keysOfScene(board, s.id).map((key) => {
                                                const slot = slotOfKey(key);
                                                const label = `${i + 1}${slot !== null ? slotLetter(slot) : ''}`;
                                                const on = col.sceneIds.includes(key);
                                                const other = !on ? lookName(key) : undefined;
                                                const absent = !presence.includes(i);
                                                return (
                                                    <button key={key} className={`dd-chip${on ? ' on' : ''}${other ? ' taken' : ''}${absent ? ' absent' : ''}${slot !== null ? ' slot' : ''}`}
                                                        title={`Sc ${label} · ${s.label.replace(/^Sc\.\d+\s*·?\s*/, '')}${storyDays[i] ? ` · ${storyDays[i]}` : ''}${absent ? ` (${name} isn\u2019t in this scene)` : ''}\n${on ? `Worn here — click to clear` : other ? `${other} is worn here — click to switch to ${col.name}` : `Click to wear ${col.name} here`}`}
                                                        onClick={() => apply((b) => toggleScene(b, col.id, key))}>{label}</button>
                                                );
                                            }))}
                                        </div>
                                    </div>
                                )}
                                <div className="dd-items">
                                    {col.items.map((it) => (
                                        <Card
                                            key={it.id}
                                            item={it}
                                            url={it.mediaKey ? urls[it.mediaKey] : undefined}
                                            picked={col.pickedItemId === it.id}
                                            canPick={col.kind === 'look'}
                                            selected={selected.includes(it.id)}
                                            editing={editingNote === it.id}
                                            onDrop={(e) => onDrop(e, col.id, it.id)}
                                            onPick={() => apply((b) => togglePick(b, it.id))}
                                            onSelect={() => toggleSelect(it.id)}
                                            onOpen={() => openEditor(col, it)}
                                            onEditNote={() => setEditingNote(it.id)}
                                            onSaveNote={(text) => { setEditingNote(null); if (text !== (it.text ?? '')) apply((b) => updateItem(b, it.id, { text })); }}
                                            onWide={() => apply((b) => updateItem(b, it.id, { wide: !it.wide }))}
                                            onRemove={() => apply((b) => removeItem(b, it.id))}
                                        />
                                    ))}
                                </div>
                                <div className="dd-drop">
                                    <b>Drop</b> pictures, files or links · <b>Ctrl+V</b> paste a screenshot or link
                                    <span className="dd-drop-acts">
                                        <button onClick={() => { fileColRef.current = col.id; fileRef.current?.click(); }}>＋ picture</button>
                                        <button onClick={() => apply((b) => addItem(b, col.id, makeItem('note', { text: '' })))}>＋ note</button>
                                        <button
                                            className={edit && edit.colId === col.id && !edit.itemId ? 'on' : ''}
                                            onClick={() => (edit && edit.colId === col.id && !edit.itemId ? setEdit(null) : openEditor(col))}
                                            title={edit && edit.colId === col.id && !edit.itemId ? 'Close the image editor' : 'Make a new picture in the image editor'}
                                        >✦ Make it</button>
                                    </span>
                                </div>
                            </div>
                        ))}
                        <button className="dd-addcol" onClick={() => apply(addLook)}>＋ Add look</button>
                    </div>

                    {edit && (
                        <ImageEditor
                            layout="drawer"
                            sourceUrl={edit.url}
                            context="bible"
                            label={`${name} · ${DEPT_LABEL[dept]} · ${edit.caption}`}
                            initialMode={edit.url ? 'recreate' : 'describe'}
                            initialPrompt={edit.url ? '' : (edit.brief || `${name}, ${DEPT_LABEL[dept].toLowerCase()}`)}
                            contextPanel={buildContextPanel?.(edit.caption)}
                            onResult={(u, meta) => { void onEdited(u, meta); }}
                            onClose={() => setEdit(null)}
                        />
                    )}

                    {comparing && (
                        <div className="dd-cmp">
                            <div className="dd-cmp-h"><b>Compare · side by side</b><button className="dd-tb" onClick={() => setComparing(false)}>Back to desk ✕</button></div>
                            <div className="dd-cmp-b">
                                {selectedItems.map(({ col, item }) => (
                                    <div key={item.id} className="dd-cmp-c">
                                        <div className="dd-cmp-img">{item.mediaKey && urls[item.mediaKey] ? <img src={urls[item.mediaKey]!} alt={item.caption ?? ''} /> : <span>picture not loaded</span>}</div>
                                        <div className="dd-cmp-row">
                                            <span>{col.name} · {item.caption}</span>
                                            {col.kind === 'look' && (
                                                <button className={`dd-tb${col.pickedItemId === item.id ? ' hot' : ''}`} onClick={() => apply((b) => togglePick(b, item.id))}>
                                                    {col.pickedItemId === item.id ? '★ Picked' : '★ Pick this'}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <div className="dd-foot">
                    <span><b>{picked} of {looks}</b> look{looks === 1 ? '' : 's'} picked</span>
                    <span>★ = the director&apos;s pick → becomes {name}&apos;s look in those scenes (strip + generated shots) · double-click a picture to edit it</span>
                </div>

                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => {
                    const col = fileColRef.current ?? firstLook;
                    for (const f of [...(e.target.files ?? [])]) void pinBlob(col, f, f.name);
                    e.target.value = '';
                }} />
            </div>
        </div>
    );
    return typeof document === 'undefined' ? null : createPortal(desk, document.body);
}

/* ── one pinned card ── */
function Card(p: {
    item: DeptItem; url?: string | null; picked: boolean; canPick: boolean; selected: boolean; editing: boolean;
    onDrop: (e: React.DragEvent) => void; onPick: () => void; onSelect: () => void; onOpen: () => void;
    onEditNote: () => void; onSaveNote: (t: string) => void; onWide: () => void; onRemove: () => void;
}) {
    const { item: it } = p;
    const cls = `dd-it dd-it--${it.kind}${it.wide ? ' wide' : ''}${p.picked ? ' picked' : ''}${p.selected ? ' sel' : ''}`;
    return (
        <div
            className={cls}
            style={{ transform: `rotate(${it.tilt}deg)` }}
            draggable={!p.editing}
            onDragStart={(e) => { e.dataTransfer.setData(ITEM_MIME, it.id); e.dataTransfer.effectAllowed = 'move'; }}
            onDragOver={(e) => { e.preventDefault(); }}
            onDrop={p.onDrop}
            onDoubleClick={it.kind === 'image' ? p.onOpen : it.kind === 'note' ? p.onEditNote : undefined}
            title={it.kind === 'image' ? 'Double-click to work on it in the image editor' : it.kind === 'note' ? 'Double-click to write' : undefined}
        >
            {it.kind === 'image' && (<>
                <div className="dd-pic">{p.url ? <img src={p.url} alt={it.caption ?? ''} draggable={false} /> : <span>{p.url === null ? 'missing' : '…'}</span>}</div>
                <div className="dd-cap">{it.caption}</div>
                <button className="dd-tick" onClick={p.onSelect} title="Tick for Compare">✓</button>
                {p.canPick && <button className="dd-star" onClick={p.onPick} title={p.picked ? 'The director\u2019s pick (click to remove)' : 'Make this the director\u2019s pick'}>★</button>}
            </>)}
            {it.kind === 'note' && (p.editing || !it.text
                ? <textarea autoFocus className="dd-note-ta" defaultValue={it.text ?? ''} placeholder="Write a note…" onBlur={(e) => p.onSaveNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur(); }} />
                : <div className="dd-note">{it.text}</div>)}
            {it.kind === 'quote' && (<><small>{it.sceneLabel}</small><div>&ldquo;{it.text}&rdquo;</div></>)}
            {it.kind === 'link' && (
                <a href={it.url} target="_blank" rel="noreferrer" draggable={false} onClick={(e) => e.stopPropagation()}>
                    <span className="dd-fav">{(it.caption ?? '?').slice(0, 1).toUpperCase()}</span>
                    <span>{it.caption}<u>{it.url}</u></span>
                </a>
            )}
            <span className="dd-it-acts">
                {(it.kind === 'image' || it.kind === 'note') && <button onClick={p.onWide} title={it.wide ? 'Make smaller' : 'Make wider'}>{it.wide ? '⇤' : '⇥'}</button>}
                <button onClick={p.onRemove} title="Remove from the desk">×</button>
            </span>
        </div>
    );
}

function linesOfScene(lines: ScreenplayLine[], sceneIdx: number): ScreenplayLine[] {
    const per = sceneIndexPerLine(lines);
    return lines.filter((_, i) => per[i] === sceneIdx);
}

/** Save a department board on the character (+ keep the ★ picks as looks). Shared by the desk and
    the continuity strip, so both always write the same record. Loud on failure. */
export function saveDeptBoard(entityId: string, dept: DeptKind, next: DeptBoard): boolean {
    const st = useProjectStore.getState();
    const ent = st.project?.bibleEntities?.find((e) => e.id === entityId);
    if (!ent) { appToast.error('This character could not be found, so the change was not saved.', `Entity ${entityId}`, SOURCE); return false; }
    try {
        st.updateBibleEntity(entityId, { departments: { ...(ent.departments ?? {}), [dept]: next } });
    } catch (err) {
        appToast.error(`The ${DEPT_LABEL[dept]} looks could not be saved.`, err instanceof Error ? err.message : String(err), SOURCE);
        return false;
    }
    syncPicks(entityId, dept, next);
    return true;
}

/* The director's pick → a character LOOK (one per desk look), bound to its first scene.
   The continuity strip and shot generation already read looks. */
function syncPicks(entityId: string, dept: DeptKind, board: DeptBoard) {
    try {
        const st = useProjectStore.getState();
        const ent = st.project?.bibleEntities?.find((e) => e.id === entityId);
        if (!ent) return;
        const prefix = `dept-${dept}-`;
        const existing = new Map((ent.looks ?? []).filter((l) => l.id.startsWith(prefix)).map((l) => [l.id, l]));
        const wanted = new Set<string>();
        for (const col of board.columns) {
            if (col.kind !== 'look' || !col.pickedItemId) continue;
            const item = col.items.find((i) => i.id === col.pickedItemId);
            if (!item?.mediaKey) continue;
            const id = `${prefix}${col.id}`;
            wanted.add(id);
            const fields = {
                name: `${col.name} · ${DEPT_LABEL[dept]}`,
                description: item.caption ?? '',
                imageRef: item.mediaKey,
                sceneId: col.sceneIds.length ? sceneOfKey(col.sceneIds[0]) : undefined,
                ...(dept === 'wardrobe' ? { wardrobe: item.caption ?? col.name } : { makeup: item.caption ?? col.name }),
            };
            const prev = existing.get(id);
            if (!prev) st.addCharacterLook(entityId, { id, ...fields });
            else if (prev.imageRef !== fields.imageRef || prev.name !== fields.name || prev.sceneId !== fields.sceneId || prev.description !== fields.description) {
                st.updateCharacterLook(entityId, id, fields);
            }
        }
        for (const id of existing.keys()) if (!wanted.has(id)) st.removeCharacterLook(entityId, id);
    } catch (err) {
        appToast.error('The director\u2019s pick could not be saved as a look.', err instanceof Error ? err.message : String(err), SOURCE);
    }
}

export default DepartmentDesk;
