'use client';
/* A Story Bible card on the Muybridge canvas (bible-canvas.ts). Saves ONLY { kind, entityId }; everything shown is
   read live from the project's Bible by id. Progressive: name → picture → (characters) versions. Edits go through the
   SAME bible-actions update* the Bible page uses; the picture through makeBibleCardPicture (the Bible's picture route,
   price shown first) or a Bin picture dropped on the card (persistBibleImage, durable).
   LOOK = the tool cards' shell (ToolCardShell `.mb-tool-card.tool-card`: head NAME · TAG, body, foot), Bible accent
   --mb-bible. Every save is read back by id — a write that didn't land is a loud error, never a silent old value. */

import React, { memo, useEffect, useState } from 'react';
import { Handle, Position, type NodeProps, useReactFlow } from '@xyflow/react';
import { BIBLE_OUT } from './canvas-cables';
import { withLightBox, CARD_W } from './card/light-box';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useMediaUrl } from '@/hooks/use-media-url';
import { appToast } from '@/hooks/use-app-toast';
import * as bibleActions from '@/lib/bible-actions';
import type { BibleEntity } from '@/lib/schema';
import type { CharacterBible } from '@/lib/agents/types';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { getCanvasCardDoors } from './ltx/muybridge-handle';
import LocationSteps from './LocationSteps';
import { referencePictureOf } from '@/lib/bible-mentions';
import { MakeItsPicture } from '@/components/bible/MakeItsPicture';
import { BIBLE_KIND_WORD, bibleEntry, bibleReferenceOf, newBibleEntry, removedWords, type BibleCardData, type BibleCardKind } from './bible-canvas';

/** The same icons the right-click menu's New character / location / prop rows use (GraphContextMenu). */
const KIND_ICON: Record<BibleCardKind, keyof typeof ICONLY_PICKS> = { character: 'characters', location: 'locations', object: 'props' };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The words the card edits: a character's look + wardrobe, a place's / prop's description. Same fields the Bible shows. */
function lookOf(e: BibleEntity): string {
    return e.type === 'character' ? (e.physicalDescription ?? '') : (e.description ?? '');
}
const FIELD_WORD = { name: 'Name', look: 'Look', wardrobe: 'Wardrobe' } as const;
/** What the Bible holds now for this field (read back by id). */
function savedValue(e: BibleEntity | undefined, field: 'name' | 'look' | 'wardrobe'): string | undefined {
    if (!e) return undefined;
    return field === 'name' ? e.name : field === 'look' ? lookOf(e) : (e.wardrobe ?? '');
}
/** Save through the Bible's own update* (bible-actions), then read it back — not saved = a plain error. */
export function saveField(e: BibleEntity, field: 'name' | 'look' | 'wardrobe', value: string): void {
    writeField(e, field, value);
    if (savedValue(bibleEntry(e.id), field) !== value) throw new Error(`The Story Bible didn't take the new ${FIELD_WORD[field].toLowerCase()} — it still shows the old words.`);
}
function writeField(e: BibleEntity, field: 'name' | 'look' | 'wardrobe', value: string): void {
    if (field === 'name') {
        if (!value) throw new Error('A Bible entry needs a name.');
        if (e.type === 'character') bibleActions.updateCharacter(e.id, { name: value });
        else if (e.type === 'location') bibleActions.updateLocation(e.id, { name: value });
        else bibleActions.updateObject(e.id, { name: value });
        return;
    }
    if (e.type === 'character') {
        // updateCharacter writes appearance.hair (+ distinguishing) → physicalDescription ('' clears it), appearance.clothing → wardrobe.
        const appearance = (field === 'look' ? { hair: value } : { clothing: value }) as unknown as CharacterBible['appearance'];
        bibleActions.updateCharacter(e.id, { appearance });
    } else if (e.type === 'location') bibleActions.updateLocation(e.id, { keyFeatures: [value] });
    else bibleActions.updateObject(e.id, { description: value });
}

function Field({ label, value, placeholder, onSave }: { label: string; value: string; placeholder: string; onSave: (v: string) => void }) {
    const [editing, setEditing] = useState(false);
    if (editing) {
        return (
            <label className="bible-card__field">
                <span className="bible-card__k">{label}</span>
                <input autoFocus className="bible-card__input nodrag" defaultValue={value} placeholder={placeholder}
                    onBlur={(ev) => { setEditing(false); const v = ev.target.value.trim(); if (v !== value) onSave(v); }}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur(); if (ev.key === 'Escape') { ev.stopPropagation(); setEditing(false); } }} />
            </label>
        );
    }
    return (
        <button type="button" className="bible-card__field bible-card__field--show nodrag" title="Click to change" onClick={() => setEditing(true)}>
            <span className="bible-card__k">{label}</span>
            <span className={value ? 'bible-card__v' : 'bible-card__v bible-card__v--empty'}>{value || placeholder}</span>
        </button>
    );
}

/** Pending card: asks for the name; nothing exists in the Bible until a real name is given. Enter or Create. */
function NameStep({ id, kind }: { id: string; kind: BibleCardKind }) {
    const { updateNodeData } = useReactFlow();
    const [name, setName] = useState('');
    const [err, setErr] = useState<string | null>(null);
    const word = BIBLE_KIND_WORD[kind];
    const commit = () => {
        try {
            const e = newBibleEntry(kind, name);
            updateNodeData(id, { entityId: e.id });
            appToast.success(`${e.name} is in the Story Bible`, `A new ${word}, on the canvas and on the Bible page.`);
        } catch (e) { setErr(errText(e)); }
    };
    const cancel = () => getCanvasCardDoors()?.remove(id);
    return (
        <>
            <div className="bible-card__body">
                <label className="bible-card__field">
                    <span className="bible-card__k">Name the new {word}</span>
                    <input autoFocus className="bible-card__input nodrag" value={name}
                        placeholder={kind === 'character' ? 'e.g. Sal' : kind === 'location' ? 'e.g. The diner' : 'e.g. The red umbrella'}
                        onChange={(ev) => { setName(ev.target.value); setErr(null); }}
                        onKeyDown={(ev) => {
                            if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
                            if (ev.key === 'Escape') { ev.stopPropagation(); cancel(); }
                        }} />
                </label>
                {err ? <div className="bible-card__err" role="alert">{err}</div> : <div className="bible-card__hint">Enter or Create makes it a Story Bible entry. Esc cancels.</div>}
            </div>
            <div className="tool-card__foot">
                <button type="button" className="tool-card__btn nodrag" onClick={cancel}>Cancel</button>
                <button type="button" className="tool-card__go nodrag" onClick={commit}>Create</button>
            </div>
        </>
    );
}

type PicPhase = { step: 'idle' } | { step: 'pricing' } | { step: 'ask'; words: string } | { step: 'making' };

function PictureStep({ e }: { e: BibleEntity }) {
    const [phase, setPhase] = useState<PicPhase>({ step: 'idle' });
    const [err, setErr] = useState<string | null>(null);
    useEffect(() => { setErr(null); }, [e.id]);

    const price = async () => {
        setErr(null); setPhase({ step: 'pricing' });
        try {
            // The SAME price the AD's ask card shows for makeBiblePicture (ad-budget estimateADJobAsync).
            const [{ getADTool }, { estimateADJobAsync }] = await Promise.all([
                import('@/lib/assistant-director/ad-tools'), import('@/lib/assistant-director/ad-budget'),
            ]);
            const tool = getADTool('makeBiblePicture');
            if (!tool) throw new Error('The Bible picture tool is missing, so the price can\'t be read.');
            const est = await estimateADJobAsync(tool, { cardId: e.id });
            if (!est.engine) throw new Error('None of your keys can make a picture. Add one in Settings → Keys.');
            // NO-PRICES lock (owner 2026-11-11): the ask names the engine only — the decider still prices it (Usage).
            setPhase({ step: 'ask', words: `${est.engine}.` });
        } catch (x) { setErr(errText(x)); setPhase({ step: 'idle' }); }
    };
    const make = async () => {
        setPhase({ step: 'making' });
        try {
            const { makeBibleCardPicture } = await import('@/lib/bible-picture');
            const r = await makeBibleCardPicture(e.id, 'generate');
            if (!r.ok) { setErr(r.message); appToast.error(`${e.name}'s picture`, r.message, 'muybridge'); }
            else appToast.success(`${e.name}'s picture is made`, r.message);
        } catch (x) { setErr(errText(x)); appToast.error(`${e.name}'s picture`, errText(x), 'muybridge'); }
        setPhase({ step: 'idle' });
    };
    /* The Bin's own pick mode (requestBinPick) → saved as the Bible picture (persistBibleImage: Bin + takes, durable). */
    const pickFromBin = async () => {
        setErr(null);
        try {
            const [item] = await usePipelineUIStore.getState().requestBinPick({ role: 'image' });
            if (!item) return; // cancelled — nothing changes
            const { persistBibleImage } = await import('@/lib/bible-media');
            if (!(await persistBibleImage(e.type, e.id, item.url))) throw new Error('It could not be saved as the Bible picture.');
            appToast.success(`${e.name} has a picture`, 'Saved as the Story Bible picture.');
        } catch (x) { setErr(errText(x)); appToast.error(`${e.name}'s picture`, errText(x), 'muybridge'); }
    };

    return (
        <div className="bible-card__pic-steps">
            {phase.step === 'idle' && (
                <>
                    <button type="button" className="tool-card__go nodrag" onClick={price}>Make a picture</button>
                    <button type="button" className="tool-card__btn nodrag"
                        onClick={pickFromBin}>Pick from the Bin</button>
                </>
            )}
            {phase.step === 'pricing' && <div className="bible-card__hint">Checking the price…</div>}
            {phase.step === 'ask' && (
                <>
                    <div className="bible-card__hint">Make {e.name}&apos;s picture with {phase.words}</div>
                    <button type="button" className="tool-card__go nodrag" onClick={make}>Make it</button>
                    <button type="button" className="tool-card__btn nodrag" onClick={() => setPhase({ step: 'idle' })}>Cancel</button>
                </>
            )}
            {phase.step === 'making' && <div className="bible-card__hint">Making the picture…</div>}
            {err && <div className="bible-card__err" role="alert">{err}</div>}
        </div>
    );
}

const BibleCardNode = memo(function BibleCardNode({ id, data }: NodeProps) {
    const d = data as unknown as BibleCardData;
    const { getNode } = useReactFlow();
    // Select the LIST, not the entry: updateBibleEntity edits the entry object in place (same reference), but every
    // project write clones the list — so a Bible-page edit re-renders this card.
    const list = useProjectStore((s) => s.project?.bibleEntities);
    const entity = d.entityId ? list?.find((x) => x.id === d.entityId) : undefined;
    const picKey = entity?.media?.imageRef;
    const keyUrl = useMediaUrl(picKey);
    const pic = keyUrl ?? (entity?.imageUrl && !entity.imageUrl.startsWith('blob:') ? entity.imageUrl : null);
    const word = BIBLE_KIND_WORD[d.kind] ?? 'entry';
    const remove = () => { const r = getCanvasCardDoors()?.remove(id); if (r && !r.ok) appToast.error('Couldn\'t remove the card', r.error, 'muybridge'); };

    const newPicture = () => {
        if (!entity) return;
        try {
            const ref = bibleReferenceOf(entity.id);
            const doors = getCanvasCardDoors();
            if (!doors) throw new Error('The canvas isn\'t open.');
            const n = getNode(id);
            const at = n ? { x: n.position.x + ((n.measured?.width ?? 280) as number) + 60, y: n.position.y } : undefined;
            doors.openNewPicture(at, [ref]);
        } catch (x) { appToast.error('New picture', errText(x), 'muybridge'); }
    };

    const looks = entity?.looks?.length ?? 0;
    const takes = entity?.media?.imageVersions?.length ?? 0;

    const save = (field: 'name' | 'look' | 'wardrobe') => (v: string) => {
        if (!entity) return;
        try { saveField(entity, field, v); } catch (x) { appToast.error(`${FIELD_WORD[field]} not changed`, errText(x), 'muybridge'); }
    };

    return (
        <div className="mb-tool-card tool-card bible-card" data-bible-kind={d.kind} data-bible-step={entity ? undefined : ''}>
            <div className="tool-card__head">
                <span className="bible-card__icon" aria-hidden>
                    <IconlyHoverIcon gif={ICONLY_PICKS[KIND_ICON[d.kind] ?? 'characters'].gif} png={ICONLY_PICKS[KIND_ICON[d.kind] ?? 'characters'].png} size={14} still />
                </span>
                <span className="tool-card__name">{word}</span>
                <span className="tool-card__kind">Story Bible</span>
                <button type="button" className="muybridge-node-delete-btn nodrag" title="Remove from canvas — the Story Bible keeps it" onClick={remove}>✕</button>
            </div>
            {!d.entityId ? <NameStep id={id} kind={d.kind} /> : !entity ? (
                <>
                    <div className="bible-card__body">
                        <div className="bible-card__err" role="alert">{removedWords(d.kind)}</div>
                    </div>
                    <div className="tool-card__foot">
                        <button type="button" className="tool-card__btn nodrag" onClick={remove}>Remove from canvas</button>
                    </div>
                </>
            ) : (
                <>
                    <div className="bible-card__body">
                        <Field label="Name" value={entity.name} placeholder="Name" onSave={save('name')} />
                        <div className="bible-card__pic">
                            {pic ? <img src={pic} alt={entity.name} draggable={false} /> : <PictureStep e={entity} />}
                        </div>
                        {/* REFERENCE PICTURES (owner 2026-11-13): THE picture rule — wired in, it is never sent until it has one */}
                        {'none' in referencePictureOf(entity) && (
                            <div className="bible-card__hint" data-testid="bible-card-nopic">No picture yet · <MakeItsPicture entityId={entity.id} /></div>
                        )}
                        {entity.type === 'location' && pic && <LocationSteps e={entity} cardId={id} />}
                        <Field label={entity.type === 'character' ? 'Look' : 'What it looks like'} value={lookOf(entity)} placeholder="Add words" onSave={save('look')} />
                        {entity.type === 'character' && (
                            <Field label="Wardrobe" value={entity.wardrobe ?? ''} placeholder="Add words" onSave={save('wardrobe')} />
                        )}
                        {entity.type === 'character' && pic && (looks > 0 || takes > 0) && (
                            <div className="bible-card__hint">{[looks ? `${looks} look${looks > 1 ? 's' : ''}` : '', takes ? `${takes} earlier take${takes > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')} in the Story Bible</div>
                        )}
                    </div>
                    <div className="tool-card__foot">
                        <button type="button" className="tool-card__btn nodrag" title="The Story Bible keeps it" onClick={remove}>Remove from canvas</button>
                        {picKey && <button type="button" className="tool-card__go nodrag" onClick={newPicture}>New picture with {entity.name}</button>}
                    </div>
                </>
            )}
            {/* Job 4: ONE out point — wire it into a shot / Edit card, or let go on empty canvas for a New picture (canvas-cables) */}
            <Handle type="source" position={Position.Right} id={BIBLE_OUT} className="tool-card__port tool-card__port--bible"
                title="Wire into a shot or an Edit card — it goes along as an @mention. Let go on empty canvas: New picture." />
        </div>
    );
});

/** LIGHT BOX (light-size round 2): a FIXED box — head 28 + body + foot 30 (muybridge-nodes.css `.bible-card`; the body
 *  scrolls inside, the card never grows). Naming it / its entry removed (`data-bible-step`) = the short body. */
export const BIBLE_ROWS = { head: 28, body: 410, stepBody: 80, foot: 30 } as const;
export default withLightBox(BibleCardNode, ({ data }) => {
    const eid = typeof data.entityId === 'string' ? data.entityId : '';
    const has = !!eid && !!useProjectStore.getState().project?.bibleEntities?.some(x => x.id === eid);
    return { w: CARD_W, rows: BIBLE_ROWS.head + (has ? BIBLE_ROWS.body : BIBLE_ROWS.stepBody) + BIBLE_ROWS.foot };
});
