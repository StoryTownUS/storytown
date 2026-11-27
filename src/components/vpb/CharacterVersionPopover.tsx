'use client';

/* ═══════════════════════════════════════════════════════════════
   CharacterVersionPopover — v1.19 "which version of her" + "pictures sent"

   Opens under a shot card's character pill. Lets the director pick which
   Wardrobe look this ONE shot wears (instead of the scene's default) and
   exactly which pictures go to the image AI for this character, in this
   shot. Esc closes only this popover. Solid surface — the house .st-ctx
   look (see .cvp-pop below), not a modal, not the Bible card.

   Writes go through setCastChoice() (src/lib/shot-bible-context.ts) →
   updateShotRow(shotRow.id, { castChoice }). Identity by id throughout;
   mediaKeys are resolved to display URLs via useMediaUrls (never stored
   as blob: URLs — house law).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect } from 'react';
import { useMediaUrls } from '@/hooks/use-media-url';
import { useNavigation } from '@/hooks/use-navigation';
import { appToast } from '@/hooks/use-app-toast';
import { setCastChoice, type CharacterShotContext } from '@/lib/shot-bible-context';
import type { ShotRow } from '@/lib/schema';

interface CharacterVersionPopoverProps {
    character: CharacterShotContext;
    shotRow: ShotRow;
    shotLabel: string;
    /** "Sc.N" for the header — undefined when the shot isn't linked to a scene. */
    sceneLabel?: string;
    /** Viewport rect of the clicked pill — anchors the popover just under it. */
    anchorRect: { left: number; bottom: number };
    onUpdateShotRow: (id: string, updates: Partial<ShotRow>) => void;
    onClose: () => void;
    /** the Bible card's own face picture (entity.imageUrl) — it may not be in the media store */
    faceUrl?: string;
}

export default function CharacterVersionPopover({
    character: c, shotRow, shotLabel, sceneLabel, anchorRect, onUpdateShotRow, onClose, faceUrl,
}: CharacterVersionPopoverProps) {
    const { navigateTo } = useNavigation();
    const popRef = React.useRef<HTMLDivElement>(null);

    // Esc closes ONLY this popover — not the card, not anything else.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    // Click outside also closes it (standard popover behavior; the pill that opened it
    // carries data-cvp-trigger so re-clicking it toggles instead of double-firing).
    useEffect(() => {
        const onDown = (e: MouseEvent) => {
            const t = e.target as HTMLElement;
            if (popRef.current && !popRef.current.contains(t) && !t.closest('[data-cvp-trigger]')) onClose();
        };
        document.addEventListener('mousedown', onDown, true);
        return () => document.removeEventListener('mousedown', onDown, true);
    }, [onClose]);

    // All the pictures this popover shows — look thumbnails + reference thumbnails — resolved
    // in one pass. No blob: URLs are ever stored; these are runtime-only display URLs.
    const allKeys = [
        ...c.wardrobeLooks.map((l) => l.pickedMediaKey).filter((k): k is string => !!k),
        ...c.refOptions.map((o) => o.mediaKey),
    ];
    const urls = useMediaUrls(allKeys);

    const wornLookId = c.looks.find((l) => l.dept === 'wardrobe')?.lookId;

    const pickLook = (lookId: string | null) => {
        try {
            onUpdateShotRow(shotRow.id, { castChoice: setCastChoice(shotRow.castChoice, c.entityId, { lookId }) });
        } catch (err) {
            appToast.error(`Could not set ${c.name}'s look for this shot`, err instanceof Error ? err.message : String(err), 'cvp');
        }
    };

    const toggleRef = (mediaKey: string) => {
        try {
            const want = new Set(c.refsSent);
            if (want.has(mediaKey)) want.delete(mediaKey); else want.add(mediaKey);
            const next = c.refOptions.map((o) => o.mediaKey).filter((k) => want.has(k));
            onUpdateShotRow(shotRow.id, { castChoice: setCastChoice(shotRow.castChoice, c.entityId, { refs: next }) });
        } catch (err) {
            appToast.error(`Could not change ${c.name}'s pictures for this shot`, err instanceof Error ? err.message : String(err), 'cvp');
        }
    };

    const resetRefs = () => {
        try {
            onUpdateShotRow(shotRow.id, { castChoice: setCastChoice(shotRow.castChoice, c.entityId, { refs: null }) });
        } catch (err) {
            appToast.error(`Could not reset ${c.name}'s pictures`, err instanceof Error ? err.message : String(err), 'cvp');
        }
    };

    return (
        <div ref={popRef} className="cvp-pop st-ctx" style={{ left: anchorRect.left, top: anchorRect.bottom + 4 }} onClick={(e) => e.stopPropagation()}>
            <div className="cvp-head">
                <b>{c.name} in {shotLabel}</b>
                {sceneLabel && <span className="cvp-scene">{sceneLabel}</span>}
                <span className="cvp-sp" />
                <button className="cvp-lnk" onClick={() => {
                    try { sessionStorage.setItem('st-open-bible-card', JSON.stringify({ id: c.entityId, type: 'character' })); } catch { /* storage off: still navigate, the Bible opens without the card */ }
                    onClose();
                    navigateTo('story-bible');
                }}>Open card ↗</button>
            </div>

            <div className="cvp-sec">
                <div className="cvp-lab">Which version</div>
                <div className="cvp-looks">
                    {c.wardrobeLooks.map((look) => {
                        const isWorn = look.id === wornLookId;
                        const isScene = look.id === c.sceneLookId;
                        const url = look.pickedMediaKey ? urls.get(look.pickedMediaKey) : undefined;
                        return (
                            <button
                                key={look.id}
                                className={`cvp-lk${isWorn ? ' cvp-lk-sel' : ''}`}
                                onClick={() => pickLook(isScene ? null : look.id)}
                                title={look.name}
                            >
                                <div className="cvp-th" style={{ background: url ? undefined : (look.color || '#2a2a2e') }}>
                                    {url && <img src={url} alt={look.name} />}
                                    {look.pickedMediaKey && <i>★</i>}
                                </div>
                                <div className="cvp-ln">
                                    <span className="cvp-dot" style={{ background: look.color || '#8a8a92' }} />
                                    {look.name}
                                </div>
                                {isScene && <span className="cvp-def">scene</span>}
                            </button>
                        );
                    })}
                    {c.wardrobeLooks.length === 0 && (
                        <div className="cvp-empty">No Wardrobe looks on {c.name}'s desk yet.</div>
                    )}
                </div>
            </div>

            <div className="cvp-sec">
                <div className="cvp-lab">Pictures sent to the image AI</div>
                {c.refOptions.length === 0 ? (
                    <div className="cvp-empty">No picture — the AI only gets the words.</div>
                ) : (
                    <div className="cvp-refs">
                        {c.refOptions.map((o) => {
                            const on = c.refsSent.includes(o.mediaKey);
                            const url = urls.get(o.mediaKey) ?? (o.kind === 'face' ? faceUrl : undefined);
                            return (
                                <button key={o.mediaKey} className="cvp-rf" onClick={() => toggleRef(o.mediaKey)} title={o.label}>
                                    <div className="cvp-rf-t" style={{ background: url ? undefined : '#2a2a2e' }}>
                                        {url && <img src={url} alt={o.label} />}
                                        <span className={`cvp-ck${on ? ' cvp-ck-on' : ''}`} />
                                    </div>
                                    <span className="cvp-rf-label">{o.label}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
                {c.refsSent.length === 0 && c.refOptions.length > 0 && (
                    <div className="cvp-empty" style={{ marginTop: 6 }}>No picture — the AI only gets the words.</div>
                )}
                {c.refsCustom && (
                    <button className="cvp-lnk" style={{ marginTop: 6 }} onClick={resetRefs}>Reset</button>
                )}
            </div>

            {c.lookOverride && (
                <div className="cvp-note">
                    This shot only — {sceneLabel || 'this scene'} wears{' '}
                    <b style={{ color: c.wardrobeLooks.find((l) => l.id === c.sceneLookId)?.color || undefined }}>
                        {c.wardrobeLooks.find((l) => l.id === c.sceneLookId)?.name || 'a different look'}
                    </b>.
                </div>
            )}
        </div>
    );
}
