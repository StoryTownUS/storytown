'use client';
/* The Story Bible shelf — the "Story Bible" tab of the Bin drawer (bible-canvas.ts). Lists the project's characters ·
   locations · props from the SAME Bible record the Bible page reads (project-store bibleEntities); wardrobe shows on its
   character. Drag one onto the Muybridge canvas → a Bible card holding only its id; "Put on canvas" runs
   putBibleEntryOnCanvas (the AD's putBibleOnCanvas door). */

import React, { useMemo } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useThumbUrl } from '@/hooks/use-media-url';
import { appToast } from '@/hooks/use-app-toast';
import type { BibleEntity } from '@/lib/schema';
import { BIBLE_DRAG_MIME, BIBLE_KINDS, putBibleEntryOnCanvas, type BibleCardKind } from './bible-canvas';
import { LoadingLine } from '@/components/ui/loading-line';
import { useProjectStillLoading } from '@/hooks/use-project-hydration';

const HEAD: Record<BibleCardKind, string> = { character: 'Characters', location: 'Locations', object: 'Props' };

/** Pure: the shelf's three lists, by kind, in the Bible's own order. */
export function shelfLists(entities: readonly BibleEntity[] | undefined): Record<BibleCardKind, BibleEntity[]> {
    const out: Record<BibleCardKind, BibleEntity[]> = { character: [], location: [], object: [] };
    for (const e of entities ?? []) if (e.type in out) out[e.type as BibleCardKind].push(e);
    return out;
}

function ShelfItem({ e }: { e: BibleEntity }) {
    const thumb = useThumbUrl(e.media?.imageRef);
    const pic = thumb ?? (e.imageUrl && !e.imageUrl.startsWith('blob:') ? e.imageUrl : null);
    const put = () => {
        const r = putBibleEntryOnCanvas(e.id);
        if (!r.ok) appToast.error(`Couldn't put ${e.name} on the canvas`, r.error, 'muybridge');
        else if (r.existing) appToast.success(`${e.name} is already on the canvas.`, 'Shown and selected — no second card.');
        else appToast.success(`${e.name} is on the canvas.`, 'In the middle of the view, selected.');
    };
    return (
        <div className="bible-shelf__item" draggable title={`Drag ${e.name} onto the canvas`}
            onDragStart={(ev) => { ev.dataTransfer.setData(BIBLE_DRAG_MIME, JSON.stringify({ kind: e.type, entityId: e.id })); ev.dataTransfer.effectAllowed = 'copy'; }}>
            <div className="bible-shelf__thumb">{pic ? <img src={pic} alt="" draggable={false} /> : <span>No picture</span>}</div>
            <div className="bible-shelf__words">
                <span className="bible-shelf__name">{e.name}</span>
                {e.type === 'character' && e.wardrobe && <span className="bible-shelf__sub">Wardrobe: {e.wardrobe}</span>}
            </div>
            <button type="button" className="bible-shelf__put" onClick={put}>Put on canvas</button>
        </div>
    );
}

export default function BibleShelf() {
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    const lists = useMemo(() => shelfLists(entities), [entities]);
    const empty = BIBLE_KINDS.every((k) => lists[k].length === 0);
    const projectLoading = useProjectStillLoading();
    return (
        <div className="bible-shelf">
            {projectLoading && <div className="bible-shelf__empty"><LoadingLine text="Opening your project…" /></div>}
            {empty && !projectLoading && <div className="bible-shelf__empty">The Story Bible is empty. Right-click the canvas → New character, New location or New prop to start one.</div>}
            {BIBLE_KINDS.map((k) => lists[k].length > 0 && (
                <section key={k} className="bible-shelf__group">
                    <div className="bible-shelf__head">{HEAD[k]} · {lists[k].length}</div>
                    {lists[k].map((e) => <ShelfItem key={e.id} e={e} />)}
                </section>
            ))}
        </div>
    );
}
