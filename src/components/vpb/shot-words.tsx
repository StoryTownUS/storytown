'use client';
/* The shot's WORDS — the prompt box (PROPERTIES, owner GO 2026-11-14: "PROMPT FIRST, a large multi-line box at the
   top of the panel"). It lived on the shot card's back; the back is a read-only summary now, so the ONE editable
   prompt is here, drawn by SegmentSettings. It writes `seg.prompt` / `seg.mentions` — the SAME store fields the AD
   reads (readTimeline) and the runner sends — never a copy.
   `useShotWords` is also read by the card (its engine line names the Story Bible refs it will send). */
import React, { useMemo } from 'react';
import { useSegments } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { useBibleMentionBox } from '@/components/BibleMentions';
import { mentionsIn } from '@/lib/bible-mentions';
import { applyCables, wiredBibleIds } from './canvas-cables';
import { NoPictureHold } from '@/components/bible/MakeItsPicture';
import { shotReferencePlan } from './ltx/segment-provider-pick';
import type { Segment } from '@/lib/segments';
import './card-panel.css';

type Chosen = { model: { manifestId: string; modelId: string } } | null | undefined;

/** The prompt box's label for this kind of shot (sound shots: "Words to speak" — owner 2026-11-14). */
export function wordsLabel(job: string): string {
    return job === 'text-to-speech' ? 'Words to speak' : job === 'text-to-music' ? 'The music' : job === 'text-to-sfx' ? 'The sound' : 'Prompt';
}

export function useShotWords(seg: Segment | undefined, chosen: Chosen) {
    const update = useSegments(s => s.update);
    const soundJob = !!seg && /^text-to-(speech|music|sfx)$/.test(seg.job);
    // "@" in the prompt → the Story Bible list; picks saved by id on the shot (seg.mentions), read at run time.
    const mentionBox = useBibleMentionBox({
        value: seg?.prompt ?? '',
        setValue: v => { if (seg) update(seg.id, { prompt: v }); },
        links: seg?.mentions,
        setLinks: l => { if (seg) update(seg.id, { mentions: l }); },
        note: soundJob ? 'sent as their names' : 'sent as name + look + wardrobe',
    });
    // Job 4: Story Bible / camera cables into this card — the SAME words + @ list the run adds (canvas-cables applyCables).
    const cables = useSegmentWired(s => (seg ? s.byId[seg.id]?.cables : undefined));
    const cableProject = useProjectStore(s => (cables?.length ? s.project : null));
    const cableRun = useMemo(() => (seg && !soundJob && cables?.length && cableProject ? applyCables(seg.prompt, seg.mentions, cables, cableProject) : null),
        [seg, soundJob, cables, cableProject]);
    const sentFound = cableRun && cableProject ? mentionsIn(cableRun.text, cableRun.links, cableProject.bibleEntities).found : mentionBox.found;
    const wiredNames = cableRun && cableProject ? sentFound.filter(f => !mentionBox.found.some(m => m.entity.id === f.entity.id)).map(f => f.entity.name) : [];
    // VIDEO REFS: does THIS shot's engine take the pictures? Said BEFORE spending.
    let refLine = '';
    if (seg && !soundJob && sentFound.length > 0) {
        const ents = sentFound.map(f => f.entity);
        const pics = ents.reduce((n, e) => n + (e.media?.imageRef ? 1 : 0) + (e.type === 'character' && e.media?.wardrobeRef ? 1 : 0), 0);
        refLine = shotReferencePlan(seg, ents.map(e => e.name), pics, chosen ? `${chosen.model.manifestId}|${chosen.model.modelId}` : undefined).line;
    }
    return { mentionBox, cables, cableRun, sentFound, wiredNames, refLine, soundJob };
}

/** The large prompt box at the TOP of the shot's Properties (sound: "Words to speak"). */
export function ShotPromptBox({ seg, chosen }: { seg: Segment; chosen: Chosen }) {
    const { mentionBox, cables, cableRun, wiredNames, refLine } = useShotWords(seg, chosen);
    const label = wordsLabel(seg.job);
    return (
        <div className="seg-prompt" data-shot-prompt={seg.id}>
            <label className="seg-prompt__k" htmlFor={`seg-prompt-${seg.id}`}>{label}</label>
            <textarea id={`seg-prompt-${seg.id}`} className="seg-prompt__box nowheel" aria-label={label} rows={6}
                placeholder={seg.job === 'text-to-speech' ? 'The words to be spoken…' : seg.job === 'text-to-music' ? 'The music: mood, instruments, tempo…' : seg.job === 'text-to-sfx' ? 'The sound: footsteps on gravel, a door slam…' : 'What happens: who, where, the camera, the mood… (@ = Story Bible)'}
                value={seg.prompt} onChange={mentionBox.onChange} onKeyDown={mentionBox.onKeyDown} onBlur={mentionBox.onBlur} />
            {mentionBox.menu}
            {mentionBox.sends}
            {wiredNames.length > 0 && <div className="bm-sends" data-testid="cable-line">Wired in: {wiredNames.join(', ')} — sent as name + look + wardrobe.</div>}
            {cableRun?.adds.map(a => <div key={a} className="bm-sends" data-testid="cable-line">{a}</div>)}
            {cableRun?.warnings.map(w => <div key={w} className="bm-sends__warn" role="alert">{w}</div>)}
            {/* REFERENCE PICTURES: a wired no-picture Bible card holds THIS shot's run (the runner refuses with the same line) */}
            {cableRun?.refused && <div className="bm-sends__warn"><NoPictureHold ids={wiredBibleIds(cables)} testId="cable-refused" /></div>}
            {refLine && <div className="bm-sends" data-testid="video-ref-line">{refLine}</div>}
        </div>
    );
}
