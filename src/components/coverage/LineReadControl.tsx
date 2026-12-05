'use client';
import Link from 'next/link';
import { beginPageSwitch } from '@/components/ui/page-loader-store';

/* S24 (owner 2026-11-16): LINE READS on the Coverage technical script.
   LineReadControl — under each dialogue line: "Read" (PAID: asked first — engine · characters, no price) → a new take in the speaker's
   Story Bible card voice; the takes as ▶ 1 ▶ 2 … (the selected one marked; click its number = pick it); a read whose line
   changed since is marked, never deleted. No voice on the speaker's card → "Pick a voice for Amanda" + a button to her card.
   SceneReadsButton — "Read the whole scene": ONE ask for all of them, then one after another in the background.
   Both call lib/line-reads-run — the SAME functions as the AD tools. */
import React, { useState, useSyncExternalStore } from 'react';
import type { TechLine } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { useBibleViewStore } from '@/stores/bible-view-store';
import { Button } from '@/components/ui/button';
import { askConfirm } from '@/components/ui/confirm-host';
import { appToast } from '@/hooks/use-app-toast';
import { PlaySound } from '@/components/shared/PlaySound';
import { lineReadPlan, readsOfLine, isStale, STALE_WORDS } from '@/lib/line-reads';
import { makeLineRead, makeSceneReads, pickLineRead, readsInFlight, LineReadStop } from '@/lib/line-reads-run';

const openVoice = (entityId: string) => () => { useBibleViewStore.getState().openCard(entityId); };

export function LineReadControl({ line }: { line: TechLine }) {
    const p = useProjectStore((s) => s.project);
    const [busy, setBusy] = useState(false);
    // reactive: a read started by the AD / the scene button clears here the moment it ends (never stuck on "Reading…")
    const inFlight = useSyncExternalStore(readsInFlight.subscribe, () => readsInFlight.has(line.id), () => false);
    if (!p || line.kind !== 'dialogue') return null;
    const plan = lineReadPlan(p, line.id);
    const reads = readsOfLine(p, line.id);
    const pick = p.lineReadPick?.[line.id];
    const read = async () => {
        setBusy(true);
        try { await makeLineRead(line.id, askConfirm); }
        catch (err) { if (err instanceof LineReadStop) appToast.warning(err.message); /* other errors: already in the Bell */ }
        finally { setBusy(false); }
    };
    const choose = (id: string) => { try { pickLineRead(id); } catch (err) { appToast.error('The read was not picked.', err instanceof Error ? err.message : String(err), 'Line reads'); } };
    const running = busy || inFlight;
    return (
        <div className="spe-tech-who" data-line-reads={line.id} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            {plan.ok || !plan.fixEntityId ? (
                <Button variant="text" size="text" className="text-xs underline" disabled={!plan.ok || running} data-line-read=""
                    title={plan.ok ? `Read "${plan.words}" in ${plan.speakerName}'s voice (${plan.voiceId}) — asked first` : plan.stop}
                    onClick={() => { void read(); }}>
                    {running ? 'Reading…' : 'Read'}
                </Button>
            ) : (
                <span data-line-read-stop="">
                    {plan.stop}{' '}
                    <Link href="/bible" className="underline" onClick={() => { openVoice(plan.fixEntityId!)(); beginPageSwitch('/bible'); }}>Open the card</Link>
                </span>
            )}
            {reads.map((r, i) => {
                const stale = isStale(r, line);
                return (
                    <span key={r.id} style={{ display: 'inline-flex', alignItems: 'center', fontWeight: r.id === pick ? 700 : 400 }} data-read={r.id} data-selected={r.id === pick ? '' : undefined}>
                        <PlaySound mediaKey={r.mediaKey} title={`Read ${i + 1} · ${r.voiceId}: "${r.words}"${stale ? ` — ${STALE_WORDS}` : ''}`} />
                        <Button variant="text" size="text" className="text-xs" title={r.id === pick ? 'The selected read' : 'Pick this read'} onClick={() => choose(r.id)}>
                            {i + 1}{r.id === pick ? '✓' : ''}
                        </Button>
                        {stale && <span title={STALE_WORDS} data-read-stale="">⚠</span>}
                    </span>
                );
            })}
        </div>
    );
}

export function SceneReadsButton({ sceneId }: { sceneId: string }) {
    const hasDialogue = useProjectStore((s) => !!s.project?.scenes.find((x) => x.id === sceneId)?.techLines?.some((t) => t.kind === 'dialogue'));
    const [busy, setBusy] = useState(false);
    if (!hasDialogue) return null;
    const go = async () => {
        setBusy(true);
        try {
            const r = await makeSceneReads(sceneId, askConfirm);
            if (r) await r.done;
        } catch (err) {
            if (err instanceof LineReadStop) appToast.warning(err.message);
            else appToast.error('The scene reads did not start', err instanceof Error ? err.message : String(err), 'Line reads');
        } finally { setBusy(false); }
    };
    return (
        <Button variant="outline" size="sm" disabled={busy} data-scene-reads="" title="Every dialogue line in its speaker's card voice — asked first, once" onClick={() => { void go(); }}>
            {busy ? 'Reading the scene…' : 'Read the whole scene'}
        </Button>
    );
}
