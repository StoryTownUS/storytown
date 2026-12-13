/* ═══════════════════════════════════════════════════════════════
   KR-3 (Klotho run 2026-11-17): a Bell line that names a FIXABLE state is re-checked against the live project and
   marked resolved once the state is fixed ("Pick a voice for Voice Over" after Voice Over got a voice). A resolved
   line is never handed to the AD (error-log-store `bellForAD`) and shows struck through in the Bell.
   Read by the text of the line (old saved lines too). ponytail: four phrasings; a new fixable line = one rule here.
   ═══════════════════════════════════════════════════════════════ */

import { entityNameKey } from '@/lib/entity-name-key';
import { useErrorLogStore, bellFor, bellProjectNow, type ErrorLogEntry } from '@/stores/error-log-store';

/** The live state the rules read. A `null` count = not checked since the line was posted → never "fixed". */
export interface BellLive {
    entry: (name: string) => { voice: boolean; picture: boolean } | undefined;
    unlinkedSince: (at: number) => number | null;
    offlineSince: (at: number) => number | null;
    /** When this browser last saved every waiting cost row (0 = never) — usage-outbox. */
    usageClearedAt?: () => number;
}

const namesIn = (s: string) => s.split(/\s*,\s*|\s+and\s+/).map((n) => n.trim()).filter(Boolean);

/** Pure: is the state this line names fixed now? false when the line is not a fixable kind or the state is unknown. */
export function fixedNow(e: Pick<ErrorLogEntry, 'message' | 'timestamp'>, live: BellLive): boolean {
    const m = e.message.trim();
    const voice = /^Pick a voice for (.+?)\.?$/i.exec(m);
    if (voice) return !!live.entry(voice[1])?.voice;
    const pic = /^(.+?) (?:has|have) no Bible picture/i.exec(m);
    if (pic) { const ns = namesIn(pic[1]); return ns.length > 0 && ns.every((n) => !!live.entry(n)?.picture); }
    if (/can't find (?:its|their) words/i.test(m.replace(/[‘’]/g, "'"))) return live.unlinkedSince(e.timestamp) === 0;
    if (/\bfiles? (?:is|are) offline\b/i.test(m)) return live.offlineSince(e.timestamp) === 0;
    // LTX-RUN-FIX-2: the cost records are saved again (every waiting row, after the line was posted).
    if (/^Not being saved: the cost records\b/i.test(m)) return (live.usageClearedAt?.() ?? 0) > e.timestamp;
    return false;
}

/** The live state, read from the stores (the open project). */
export async function readBellLive(): Promise<BellLive> {
    const [{ useProjectStore }, { useShotLinkStore }, ltx, outbox] = await Promise.all([
        import('@/stores/project-store'), import('@/stores/shot-link-store'), import('@/components/vpb/ltx/ltx-persist'), import('@/lib/usage-outbox'),
    ]);
    const entities = useProjectStore.getState().project?.bibleEntities ?? [];
    const links = useShotLinkStore.getState();
    return {
        entry: (name) => {
            const e = entities.find((x) => x.type !== 'lora' && entityNameKey(x.type, x.name) === entityNameKey(x.type, name));
            return e && { voice: !!e.voice?.id?.trim(), picture: !!(e.media?.imageRef || e.imageUrl) };
        },
        unlinkedSince: (at) => (links.linkedAt > at ? links.unlinked.size : null),
        offlineSince: (at) => {
            const c = ltx.offlineCheck();
            return c.at > at ? c.gone : null;
        },
        usageClearedAt: outbox.usageOutboxClearedAt,
    };
}

/** Mark the open project's fixed lines resolved. Returns how many were marked. */
export async function recheckBell(): Promise<number> {
    const store = useErrorLogStore.getState();
    const open = bellFor(store.entries, bellProjectNow()).mine.filter((e) => !e.resolved);
    if (!open.length) return 0;
    const live = await readBellLive();
    const ids = open.filter((e) => fixedNow(e, live)).map((e) => e.id);
    store.markResolved(ids);
    return ids.length;
}
