/* The ₿ moment next to the project name (owner's call Nov 5 2026: a moment, not a badge — grey while a seal heads
   to Bitcoin, orange when Bitcoin confirms, fades out after ~90 s; hovering holds it and explains). Same hover text
   is reused by Settings → Authorship (BitcoinHover). */
'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { HoverCard as HoverCardPrimitive } from 'radix-ui';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { BITCOIN_EXPLAINED, FLASH_MS, clearFlash, getFlash, reasonWords, subscribeFlash, type BitcoinFlash as Flash } from '@/lib/authorship/app/flash';
import './bitcoin-flash.css';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The explanation card. `facts` = the line(s) about this particular seal. */
export function BitcoinHover({ sealed, facts, children }: { sealed: boolean; facts?: React.ReactNode; children: React.ReactNode }) {
    return (
        <HoverCard openDelay={150} closeDelay={100}>
            <HoverCardTrigger asChild>{children}</HoverCardTrigger>
            {/* Portal: the card must never be clipped by the window it's in (Settings scrolls and clips). */}
            <HoverCardPrimitive.Portal>
            <HoverCardContent className="st-btc-card" side="bottom" align="start" collisionPadding={12} data-testid="btc-explained">
                <div className="st-btc-card__title">
                    {sealed ? 'Sealed in Bitcoin' : 'Sealing in Bitcoin…'} <span className={`st-btc ${sealed ? 'is-sealed' : 'is-sealing'}`}>₿</span>
                </div>
                {BITCOIN_EXPLAINED.map(t => <p key={t}>{t}</p>)}
                {facts && <div className="st-btc-card__facts">{facts}</div>}
            </HoverCardContent>
            </HoverCardPrimitive.Portal>
        </HoverCard>
    );
}

export function openAuthorshipSettings(): void {
    try { sessionStorage.setItem('storytown-settings-tab', 'authorship'); } catch { /* private mode: opens on the first tab */ }
    usePipelineUIStore.getState().setShowSettings(true);
}

export default function BitcoinFlash() {
    const flash = useSyncExternalStore(subscribeFlash, getFlash, () => null);
    const projectId = useProjectStore(s => s.project?.id ?? null);
    const [hovered, setHovered] = useState(false);
    // Which flash (by its start time) is fading; a new flash / phase change has a new `since`, so it shows fully.
    const [fadingSince, setFadingSince] = useState<number | null>(null);
    const fading = !!flash && !hovered && fadingSince === flash.since;

    // Time out after FLASH_MS (restarts on each new flash / phase change; hover holds it).
    useEffect(() => {
        if (!flash || hovered) return;
        const left = Math.max(0, flash.since + FLASH_MS - Date.now());
        const t1 = setTimeout(() => setFadingSince(flash.since), left);
        const t2 = setTimeout(() => clearFlash(), left + 1200);
        return () => { clearTimeout(t1); clearTimeout(t2); };
    }, [flash, hovered]);

    if (!flash || flash.projectId !== projectId) return null;
    const sealed = flash.phase === 'sealed';
    return (
        <BitcoinHover sealed={sealed} facts={<Facts f={flash} />}>
            <button
                type="button"
                className={`st-btc st-btc-flash ${sealed ? 'is-sealed' : 'is-sealing'} ${fading ? 'is-fading' : ''}`}
                aria-label={sealed ? 'Sealed in Bitcoin' : 'Sealing in Bitcoin'}
                data-testid="btc-flash"
                data-phase={flash.phase}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onClick={openAuthorshipSettings}
            >₿</button>
        </BitcoinHover>
    );
}

function Facts({ f }: { f: Flash }) {
    const more = f.phase === 'sealed' ? f.waiting : Math.max(0, f.waiting - 1);
    return (
        <>
            {reasonWords(f.reason)} <span>{when(f.sealAt)}</span>
            {f.phase === 'sealed'
                ? <> · in Bitcoin block <span>{f.block?.toLocaleString() ?? '—'}</span></>
                : <> · on its way into Bitcoin (usually a few hours)</>}
            {more > 0 && <><br />{more} other {more === 1 ? 'seal' : 'seals'}: sealing in Bitcoin…</>}
        </>
    );
}
