'use client';

/* ═══════════════════════════════════════════════════════════════
   The Story Bible cards, live IN the AD chat (Alejandro, 2026-10-15)
   ───────────────────────────────────────────────────────────────
   These are the REAL Bible cards (read straight from the project), not
   copies: a picture made here is the card's picture in the Story Bible.
   Each card: its picture (or an empty frame), and Generate · Redo ·
   Change · Surprise me. Plus the quick-piece progress line.
   ═══════════════════════════════════════════════════════════════ */

import { useState } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { getCachedMediaUrl } from '@/lib/media-url-cache';
import type { BibleEntity } from '@/lib/schema';
import { isStoryCard } from '@/lib/assistant-director/ad-bible-tools';
import { offScreenKinds, OFF_SCREEN_WORDS } from '@/lib/character-kind';

type Mode = 'generate' | 'redo' | 'change' | 'surprise';
const EMPTY: BibleEntity[] = [];
const kindWord = (t: string) => (t === 'object' ? 'Prop' : t === 'location' ? 'Location' : 'Character');

function pictureOf(e: BibleEntity): string | undefined {
    const cached = e.media?.imageRef ? getCachedMediaUrl(e.media.imageRef) : undefined;
    return cached || e.imageUrl || undefined;
}

export function ADBibleCards({ busy, onAction }: { busy: boolean; onAction: (cardId: string, mode: Mode, note?: string) => void }) {
    const entities = useProjectStore((s) => s.project?.bibleEntities) ?? EMPTY;
    // Location first, then the props that live in it, then characters — the order pictures are made in.
    const rank = (t: string) => (t === 'location' ? 0 : t === 'object' ? 1 : 2);
    const cards = entities.filter(isStoryCard).slice().sort((x, y) => rank(x.type) - rank(y.type));
    // KR3-12 (Klotho rerun 3): a voice-only / mentioned-only person has no face — never offered Generate (same rule as
    // bibleStatus cardsMissingPictures; a person seen in a photo still gets one).
    const scenes = useProjectStore((s) => s.project?.scenes);
    const off = offScreenKinds(cards, scenes);
    const faceless = (e: BibleEntity) => { const k = off.get(e.id); return k === 'voice' || k === 'mentioned' ? k : null; };
    const [changing, setChanging] = useState<string | null>(null);
    const [note, setNote] = useState('');
    const [working, setWorking] = useState<string | null>(null);
    if (cards.length === 0) return null;
    const run = (id: string, mode: Mode, n?: string) => { setWorking(id); onAction(id, mode, n); };
    return (
        <div className="ad-cards" aria-label="Story Bible cards">
            {cards.map((e) => {
                const pic = pictureOf(e);
                const noFace = !pic ? faceless(e) : null;
                const isWorking = busy && working === e.id;
                return (
                    <div key={e.id} className="ad-card">
                        <div className="ad-card-frame">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {pic ? <img src={pic} alt={e.name} /> : <span className="ad-card-empty">{isWorking ? 'Making…' : noFace ? 'No picture needed' : 'No picture yet'}</span>}
                            {isWorking && pic && <span className="ad-card-busy">Making…</span>}
                        </div>
                        <div className="ad-card-name">{e.name}</div>
                        <div className="ad-card-kind">{kindWord(e.type)}</div>
                        {changing === e.id ? (
                            <form className="ad-card-change" onSubmit={(ev) => { ev.preventDefault(); if (note.trim()) { run(e.id, 'change', note.trim()); setChanging(null); setNote(''); } }}>
                                <input autoFocus value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="What should change?" />
                                <button type="submit" disabled={!note.trim() || busy}>Go</button>
                            </form>
                        ) : noFace ? (
                            <div className="ad-card-actions"><span className="ad-card-kind">{OFF_SCREEN_WORDS[noFace]} — no face</span></div>
                        ) : (
                            <div className="ad-card-actions">
                                {!pic ? (
                                    <button className="ad-card-primary" disabled={busy} onClick={() => run(e.id, 'generate')}>Generate</button>
                                ) : (
                                    <>
                                        <button disabled={busy} onClick={() => setChanging(e.id)}>Change</button>
                                        <button disabled={busy} onClick={() => run(e.id, 'redo')}>Redo</button>
                                        <button disabled={busy} onClick={() => run(e.id, 'surprise')} title="A bold, different take">Surprise me</button>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

/** Idea ✓ · Look ✓ · Bible 2/3 · Storyboard · Shots — where the quick piece stands. */
/** Steps that only happen on the quick-piece route (Idea → Look → Bible → Storyboard → Shots). */
const QUICK_STEP = /^(Set the frame shape|Pick the film look|Add Story Bible cards|Make a Bible card's picture|Storyboard a quick piece|Make a shot's picture) ·/;

export function ADProgressLine() {
    const p = useProjectStore((s) => s.project);
    // Only on the quick-piece route, in THIS conversation — never on a screenplay project or an
    // ordinary chat (Alejandro, 2026-10-15: the AD has many kinds of conversations).
    const onQuickRoute = useADConversationStore((s) => s.turns.some((t) => !!t.step && QUICK_STEP.test(t.step)));
    const hasScript = useScreenplayStore((s) => (s.document?.lines ?? []).some((l) => String(l.text ?? '').trim()));
    if (!p || !onQuickRoute || hasScript) return null;
    const cards = p.bibleEntities.filter(isStoryCard);
    const withPic = cards.filter((e) => e.media?.imageRef || e.imageUrl).length;
    const vs = p.visualStyle;
    const hasLook = !!vs && Object.entries(vs).some(([k, v]) => k !== 'aspectRatio' && v && v !== 'none');
    const shots = p.shotRows.filter((r) => r.status !== 'archived');
    const shotsWithPic = shots.filter((r) => r.media?.imageRef).length;
    if (cards.length === 0 && shots.length === 0) return null;
    const step = (label: string, state: 'done' | 'now' | 'todo') => <span className={`ad-prog-step is-${state}`}>{state === 'done' ? '✓ ' : ''}{label}</span>;
    const bibleDone = cards.length > 0 && withPic === cards.length;
    return (
        <div className="ad-prog" aria-label="Where the piece stands">
            {step('Idea', 'done')}
            {step('Look', hasLook ? 'done' : 'now')}
            {step(cards.length ? `Bible ${withPic}/${cards.length}` : 'Bible', bibleDone ? 'done' : hasLook ? 'now' : 'todo')}
            {step(shots.length ? `Storyboard ${shots.length}` : 'Storyboard', shots.length ? 'done' : bibleDone ? 'now' : 'todo')}
            {step(shots.length ? `Shots ${shotsWithPic}/${shots.length}` : 'Shots', shots.length && shotsWithPic === shots.length ? 'done' : shots.length ? 'now' : 'todo')}
        </div>
    );
}
