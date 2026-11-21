/* The "₿" flash next to the project name (Phase 2 step 6, owner's call Nov 5 2026): it is a MOMENT, not a badge.
   Grey ₿ when a seal goes off to Bitcoin, orange ₿ when Bitcoin confirms it, then it fades out after FLASH_MS
   (hovering holds it). The permanent home is Settings → Authorship; the Bell keeps the "sealed in Bitcoin" line.
   Plain pub-sub, no React here (the header subscribes with useSyncExternalStore). */

import type { Seal, SealReason } from '../types.ts';

export const FLASH_MS = 90_000;

export interface BitcoinFlash {
    projectId: string;
    phase: 'sealing' | 'sealed';
    /** When the flash started (ms). */
    since: number;
    /** The seal it's about: when it was sealed, why, and (when sealed) the Bitcoin block. */
    sealAt: string;
    reason: SealReason;
    block: number | null;
    /** How many of this project's seals are still on their way (shown in the hover). */
    waiting: number;
}

let current: BitcoinFlash | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function subscribeFlash(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
export function getFlash(): BitcoinFlash | null { return current; }
export function clearFlash(): void { if (current) { current = null; emit(); } }

/** First Bitcoin block a seal's receipts name (lowest), or null while pending. */
export function sealBlock(s: Seal): number | null {
    const blocks = s.ots.filter(o => o.state === 'anchored' && typeof o.block === 'number').map(o => o.block as number);
    return blocks.length ? Math.min(...blocks) : null;
}

export function flashSealing(projectId: string, seal: Seal, waiting: number, now = Date.now()): void {
    // A confirmed seal showing right now wins over a new "on its way" for the same project until it fades.
    if (current?.projectId === projectId && current.phase === 'sealed' && now - current.since < FLASH_MS) return;
    current = { projectId, phase: 'sealing', since: now, sealAt: seal.statement.at, reason: seal.statement.reason, block: null, waiting };
    emit();
}

export function flashSealed(projectId: string, seal: Seal, waiting: number, now = Date.now()): void {
    current = { projectId, phase: 'sealed', since: now, sealAt: seal.statement.at, reason: seal.statement.reason, block: sealBlock(seal), waiting };
    emit();
}

/** "Exported" / "Session ended" — how a seal's reason reads to the creator. */
export function reasonWords(r: SealReason): string {
    return r === 'export' ? 'Exported' : 'Session ended';
}

/** The hover text (owner-approved mockup wording, Nov 5 2026). One place so the header and Settings say the same. */
export const BITCOIN_EXPLAINED = [
    "A fingerprint of this project, not the project itself, is written into Bitcoin's public record.",
    'It proves your work existed exactly like this by that date. Anyone can check it, free, without Story Town. Nobody can change it, not even us.',
    "It isn't money: it costs you nothing and earns nothing. Your work never leaves your hands.",
] as const;

export function _resetFlashForTests(): void { current = null; listeners.clear(); }
