'use client';
/* ═══════════════════════════════════════════════════════════════
   previs-1b-bodies (owner GO 2026-11-29) — a person's Body in the 3D room: the shared drop-down of the seven
   BODY_KINDS + a Height slider (metres, the kind's default ±40%, plain "1.20 m") + "Match the description" once it is
   set by hand. THE same component on the Story Bible person card AND the 3D room's person card; both call
   bible-actions setPersonBody (the AD's door too) — ONE Ctrl+Z step per change (the slider saves on release).
   Not set by hand = worked out live from the card's age / gender / looks words (lib/set3d/bodies bodyFromBible).
   ═══════════════════════════════════════════════════════════════ */

import { useState } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { StSelect } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { appToast } from '@/hooks/use-app-toast';
import { setPersonBody } from '@/lib/bible-actions';
import { BODY_KINDS, heightRange, heightWords, personBody, type BodyKindId, type PersonBody } from '@/lib/set3d/bodies';
import './body-row.css';

export default function BodyRow({ personId }: { personId: string }) {
    // the body as plain words: updateBibleEntity edits the entry IN PLACE (same object), so select a value, not the entry
    const saved = useProjectStore((s) => {
        const e = s.project?.bibleEntities.find((x) => x.id === personId);
        return e?.type === 'character' ? JSON.stringify(personBody(e)) : null;
    });
    const [draft, setDraft] = useState<number | null>(null);
    if (!saved) return null;
    const b = JSON.parse(saved) as PersonBody;
    const { min, max } = heightRange(b.kind);
    const save = (want: Parameters<typeof setPersonBody>[1]) => {
        try { setPersonBody(personId, want); } catch (err) {
            appToast.error('The body did not change.', err instanceof Error ? err.message : String(err), 'Story Bible');
        }
    };
    const shown = draft ?? b.heightM;
    return (
        <span className="st-body-row" data-body-row={personId} data-body-kind={b.kind} data-body-by-hand={b.byHand ? '' : undefined}>
            <StSelect variant="text" aria-label="Body" value={b.kind} onChange={(ev) => save({ kind: ev.target.value as BodyKindId })}>
                {BODY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.id === 'adult-man' && b.neutral ? 'Adult' : k.name}</option>)}
            </StSelect>
            <Slider className="st-body-row__slider" aria-label="Height" min={min} max={max} step={0.01} value={[shown]}
                onValueChange={([v]) => setDraft(v)} onValueCommit={([v]) => { setDraft(null); save({ heightM: v }); }}
                onKeyDown={(ev) => ev.stopPropagation()} />
            <span className="st-body-row__height" data-body-height="">{heightWords(shown)}</span>
            {b.byHand && (
                <button type="button" className="st-body-row__match" onClick={() => save(null)} data-body-match=""
                    title="Work the body out from the age, gender and looks again">
                    Match the description
                </button>
            )}
        </span>
    );
}
