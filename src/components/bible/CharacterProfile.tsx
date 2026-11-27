'use client';

/* ═══════════════════════════════════════════════════════════════
   v1.14 Character card — who they are, in ONE place.
   - CharacterProfileBlock: one paragraph from the script (click to edit).
     "from the script" / "edited by you"; "↻ Script changed" when their pages
     changed since the last read; "Script now says… Use it / Keep mine" when a
     new read disagrees with what the user wrote. Never overwritten silently.
   - CastRefs: "Cast as" — an actor name + up to 3 reference photos (durable
     MediaKeys). The image editor loads them as References automatically.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { appToast } from '@/hooks/use-app-toast';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { editProfile, acceptPending, keepMine, characterScriptSig } from '@/lib/character-profile';
import { currentProfile, readCharacterFromScript, adoptSavedScriptLooks } from '@/lib/script-to-card';
import './CharacterProfile.css';

const SOURCE = 'Character card';

function save(entityId: string, updates: Record<string, unknown>) {
    const st = useProjectStore.getState();
    if (!st.project?.bibleEntities?.some((e) => e.id === entityId)) {
        appToast.error('This character could not be found, so the change was not saved.', entityId, SOURCE);
        return;
    }
    try { st.updateBibleEntity(entityId, updates as never); }
    catch (err) { appToast.error('The change could not be saved.', err instanceof Error ? err.message : String(err), SOURCE); }
}

export function CharacterProfileBlock({ entityId }: { entityId: string }) {
    // NOTE: the project store updates a character IN PLACE (same object), so select the exact
    // fields we show — a selector returning the whole character would never re-render.
    const name = useProjectStore((s) => s.project?.bibleEntities?.find((x) => x.id === entityId)?.name);
    const saved = useProjectStore((s) => s.project?.bibleEntities?.find((x) => x.id === entityId)?.profile);
    const readSig = useProjectStore((s) => s.project?.bibleEntities?.find((x) => x.id === entityId)?.scriptReadSig);
    const e = useMemo(() => (name === undefined ? undefined : { name, scriptReadSig: readSig }), [name, readSig]);
    const lines = useScreenplayStore((s) => s.document?.lines) as ScreenplayLine[] | undefined;
    const prof = useMemo(() => {
        void saved;
        return currentProfile(useProjectStore.getState().project?.bibleEntities?.find((x) => x.id === entityId));
    }, [saved, entityId, name]);
    const [editing, setEditing] = useState(false);
    const [reading, setReading] = useState(false);
    const sig = useMemo(() => (e && lines?.length ? characterScriptSig(lines, e.name) : ''), [e, lines]);
    const changed = !!sig && sig !== e?.scriptReadSig;
    const neverRead = !e?.scriptReadSig;

    // Looks an earlier script read found (hidden since v1.13) → onto the desks, once per character.
    const lineCount = lines?.length ?? 0;
    useEffect(() => {
        if (!lineCount) return;
        const n = adoptSavedScriptLooks(entityId, lines!);
        if (n > 0) appToast.success(`${n} look${n > 1 ? 's' : ''} from the script added to ${e?.name ?? 'this character'}\u2019s desks`);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [entityId, lineCount > 0]);

    if (!e) return null;
    const text = prof.text ?? '';

    const read = async () => {
        setReading(true);
        try { await readCharacterFromScript(entityId); } finally { setReading(false); }
    };

    const status = prof.source === 'user' ? 'Edited by you' : text ? 'From the script' : 'Empty';
    const info = `${status}. Click the text to edit it (Ctrl+Enter or click away saves, Esc cancels). `
        + `This is exactly what every image prompt for ${e.name} starts with.`;
    const readTitle = changed && !neverRead
        ? `${e.name}\u2019s scenes changed since the last read. Read them again (uses your own AI key, one request). Your own words are never overwritten.`
        : `Read ${e.name}\u2019s scenes with AI and fill this in (uses your own AI key, one request). Your own words are never overwritten.`;

    return (
        <div className="cpf">
            <div className="cpf-box">
                {editing ? (
                    <textarea autoFocus className="cpf-text cpf-text--edit" defaultValue={text}
                        placeholder={`Who is ${e.name}? Age, look, manner, what drives them…`}
                        ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; } }}
                        onInput={(ev) => { const el = ev.currentTarget; el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; }}
                        onBlur={(ev) => { setEditing(false); const v = ev.target.value.replace(/\s+/g, ' ').trim(); if (v !== text) save(entityId, { profile: editProfile(prof, v) }); }}
                        onKeyDown={(ev) => {
                            if (ev.key === 'Escape') { ev.stopPropagation(); setEditing(false); }
                            if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) (ev.target as HTMLTextAreaElement).blur();
                        }} />
                ) : (
                    <p className={`cpf-text${text ? '' : ' empty'}`} role="button" tabIndex={0} title="Click to edit"
                        onClick={() => setEditing(true)} onKeyDown={(ev) => { if (ev.key === 'Enter') setEditing(true); }}>
                        {text || `Who is ${e.name}? Read it from the script, or click to write it.`}
                    </p>
                )}
                <div className="cpf-tools">
                    <span className={`cpf-info${prof.source === 'user' ? ' mine' : ''}`} tabIndex={0} aria-label={info} data-tip={info}>i</span>
                    {(changed || neverRead) && sig && (
                        <button className={`cpf-read${changed && !neverRead ? ' hot' : ''}`} disabled={reading} onClick={read} title={readTitle} aria-label={readTitle}>
                            {reading ? '…' : '↻'}
                        </button>
                    )}
                </div>
            </div>

            {prof.pending && (
                <div className="cpf-pending">
                    <b>Script now says:</b> <span>{prof.pending}</span>
                    <div className="cpf-acts">
                        <button className="cpf-btn hot" onClick={() => save(entityId, { profile: acceptPending(prof) })}>Use it</button>
                        <button className="cpf-btn" onClick={() => save(entityId, { profile: keepMine(prof) })}>Keep mine</button>
                    </div>
                </div>
            )}
        </div>
    );
}

export function CastRefs({ entityId, name }: { entityId: string; name: string }) {
    const cast = useProjectStore((s) => s.project?.bibleEntities?.find((x) => x.id === entityId)?.castRef);
    const refs = cast?.refs ?? [];
    const [urls, setUrls] = useState<Record<string, string | null>>({});
    const [editingActor, setEditingActor] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const sig = refs.map((r) => r.mediaKey).join('|');

    useEffect(() => {
        const missing = refs.map((r) => r.mediaKey).filter((k) => !(k in urls));
        if (!missing.length) return;
        let alive = true;
        void import('@/lib/media-url-cache').then(({ resolveMediaUrls }) => resolveMediaUrls(missing)).then((m) => {
            if (!alive) return;
            setUrls((p) => { const n = { ...p }; for (const k of missing) n[k] = m.get(k) ?? null; return n; });
            const lost = missing.filter((k) => !m.get(k));
            if (lost.length) appToast.error(`${lost.length} cast reference photo${lost.length > 1 ? 's' : ''} could not be found.`, lost.join(', '), SOURCE);
        }).catch((err) => appToast.error('Cast reference photos could not be loaded.', String(err), SOURCE));
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sig]);

    const addFiles = async (files: File[]) => {
        const room = 3 - refs.length;
        if (room <= 0) { appToast.error('Up to 3 reference photos per character — remove one first.', undefined, SOURCE); return; }
        const next = [...refs];
        for (const f of files.slice(0, room)) {
            if (!f.type.startsWith('image/')) { appToast.error(`\u201c${f.name}\u201d isn\u2019t a picture.`, undefined, SOURCE); continue; }
            try {
                const { putMediaToBin } = await import('@/lib/bin-media');
                const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
                const mediaKey = `cast-ref:${entityId}:${crypto.randomUUID().slice(0, 8)}`;
                await putMediaToBin(f, { mediaKey, type: 'bible', label: `${name} · cast reference`, entityId, tags: [name.trim().toLowerCase(), 'cast'] });
                const url = URL.createObjectURL(f);
                setCachedMediaUrl(mediaKey, url);
                setUrls((p) => ({ ...p, [mediaKey]: url }));
                next.push({ id: crypto.randomUUID(), mediaKey, label: cast?.actor || f.name.replace(/\.[a-z0-9]+$/i, '') });
            } catch (err) {
                appToast.error(`Couldn\u2019t save \u201c${f.name}\u201d.`, err instanceof Error ? err.message : String(err), SOURCE);
            }
        }
        save(entityId, { castRef: { actor: cast?.actor, refs: next } });
    };

    return (
        <div className="cpf-cast" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
            onDrop={(e) => { const fs = [...e.dataTransfer.files]; if (fs.length) { e.preventDefault(); void addFiles(fs); } }}>
            <span className="cpf-cast-k">Cast</span>
            {editingActor ? (
                <input autoFocus className="cpf-actor cpf-actor--edit" defaultValue={cast?.actor ?? ''} placeholder="Actor or lookalike"
                    onBlur={(e) => { setEditingActor(false); const v = e.target.value.trim(); if (v !== (cast?.actor ?? '')) save(entityId, { castRef: { actor: v || undefined, refs } }); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setEditingActor(false); } }} />
            ) : (
                <button className={`cpf-actor${cast?.actor ? '' : ' empty'}`} onClick={() => setEditingActor(true)} title="Who plays them (or who they should look like) — click to edit">
                    {cast?.actor || 'Actor or lookalike'}
                </button>
            )}
            {refs.map((r) => (
                <span key={r.id} className="cpf-ref" title={`${r.label} — used as a reference whenever you make a picture of ${name}`}>
                    {urls[r.mediaKey] ? <img src={urls[r.mediaKey]!} alt={r.label} /> : <span className="cpf-ref-ph">…</span>}
                    <button className="cpf-ref-x" aria-label="Remove reference photo" title="Remove"
                        onClick={() => save(entityId, { castRef: { actor: cast?.actor, refs: refs.filter((x) => x.id !== r.id) } })}>×</button>
                </span>
            ))}
            {refs.length < 3 && (
                <button className="cpf-ref cpf-ref--add" onClick={() => fileRef.current?.click()}
                    title={`Add a reference photo (casting shot, lookalike) — up to 3. Used automatically whenever you make a picture of ${name}. You can also drop photos here.`}
                    aria-label="Add reference photo">＋</button>
            )}
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; void addFiles(fs); }} />
        </div>
    );
}
