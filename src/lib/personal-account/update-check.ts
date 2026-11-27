/* "A new version is out" for the personal copy (owner 2026-11-26: updates come THROUGH the account). Browser-only,
   React-free, same shape as licence.ts. One POST per launch (at most once per 12 h after a good answer) to this
   copy's /api/personal-account/check-in → forwarded to the live site, which records {version, last_opened} on the
   account and answers `latest` (its own APP_VERSION). localStorage `storytown-update-check` {checked_at, latest, problem}.
   NEVER BLOCKS, NEVER THROWS: no token / offline / server down only leave `problem` (Settings shows it); the stored
   account is never touched. The live site never runs it. */

import { accountToken } from './account';
import { isPersonalMode } from '@/lib/personal-mode';
import { APP_VERSION } from '@/lib/version';

export interface UpdateCheck { checked_at: string; latest: string | null; problem: string | null }

const KEY = 'storytown-update-check';
const DISMISS_KEY = 'storytown-update-dismissed';
export const CHECK_IN_ROUTE = '/api/personal-account/check-in';
export const UPDATE_EVERY_MS = 12 * 3600_000;

/** 'vMAJOR.MINOR[.PATCH]' compared as numbers (v2.10 > v2.9). Any other shape → false (never a false alarm). */
export function isNewer(latest: string | null | undefined, current: string = APP_VERSION): boolean {
    const p = (v: string | null | undefined) => /^v(\d+)\.(\d+)(?:\.(\d+))?$/.exec(v ?? '')?.slice(1).map(n => Number(n ?? 0));
    const a = p(latest), b = p(current);
    if (!a || !b) return false;
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
}

export function lastUpdateCheck(): UpdateCheck | null {
    try {
        const c = JSON.parse(localStorage.getItem(KEY) || 'null') as UpdateCheck | null;
        return c && typeof c.checked_at === 'string' ? c : null;
    } catch { return null; }
}
const save = (c: UpdateCheck) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* storage full: the answer still shows this launch */ } return c; };

async function ask(): Promise<UpdateCheck> {
    const now = new Date().toISOString();
    const token = await accountToken();
    if (!token) return save({ checked_at: now, latest: null, problem: 'not signed in' });
    try {
        const res = await fetch(CHECK_IN_ROUTE, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ version: APP_VERSION }),
        });
        const b = await res.json().catch(() => ({})) as { latest?: unknown; error?: string };
        if (res.ok && typeof b.latest === 'string') return save({ checked_at: now, latest: b.latest, problem: null });
        return save({ checked_at: now, latest: null, problem: b.error || (res.ok ? 'Story Town sent no version' : `status ${res.status}`) });
    } catch (err) {
        return save({ checked_at: now, latest: null, problem: `can't reach this copy's own server: ${(err as Error).message}` });
    }
}

let launch: Promise<UpdateCheck | null> | null = null;

/** Once per launch (module memo — re-renders and route changes reuse it). A good answer is reused for 12 h; a failed
 *  one is retried on the next launch. Personal mode only (null on the live site, nothing sent). */
export function checkForUpdate(): Promise<UpdateCheck | null> {
    if (!isPersonalMode()) return Promise.resolve(null);
    if (!launch) {
        const last = lastUpdateCheck();
        launch = last && !last.problem && Date.now() - Date.parse(last.checked_at) < UPDATE_EVERY_MS ? Promise.resolve(last) : ask();
    }
    return launch;
}
/** Tests only: a new launch. */
export function resetUpdateLaunch(): void { launch = null; }

/** The version the notice should show, or null (none newer, or the person dismissed THAT version). */
export function noticeVersion(c: UpdateCheck | null): string | null {
    if (!c || c.problem || !isNewer(c.latest)) return null;
    try { if (localStorage.getItem(DISMISS_KEY) === c.latest) return null; } catch { /* show it */ }
    return c.latest;
}
export function dismissUpdate(version: string): void {
    try { localStorage.setItem(DISMISS_KEY, version); } catch { /* shows again next launch */ }
}

/** Settings → Authorship. A failure is said, never a green line over it. */
export function updateLine(c: UpdateCheck | null): string {
    if (!c) return 'Updates: not checked yet.';
    if (c.problem) return `Updates: not checked — ${c.problem.replace(/\.$/, '')}.`;
    if (isNewer(c.latest)) return `Updates: ${c.latest} is out (you have ${APP_VERSION}).`;
    return `Updates: up to date (${APP_VERSION}) · checked ${new Date(c.checked_at).toLocaleString()}.`;
}
