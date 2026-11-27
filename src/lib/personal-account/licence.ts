/* The licence agreement (owner 2026-11-24/26): "I agree to the Story Town Community License", ticked once per
   LICENCE_VERSION. Kept on this computer AND on the account (Supabase user_metadata.licence_accepted, written by the
   live server's /api/personal-account/licence). Browser-only, React-free.
   NEVER LOCKS ANYONE OUT: the tick is local; offline / server down / no token only leave `recorded: false` +
   the plain reason, and every launch retries (`recordLicence`). */

import { accountToken } from './account';
import { LICENCE_VERSION } from './config';

export interface LicenceAgreement { version: string; at: string; recorded: boolean; problem: string | null }

const KEY = 'storytown-licence';
export const LICENCE_ROUTE = '/api/personal-account/licence';

export function licenceAgreement(): LicenceAgreement | null {
    try {
        const a = JSON.parse(localStorage.getItem(KEY) || 'null') as LicenceAgreement | null;
        return a && typeof a.version === 'string' && typeof a.at === 'string' ? a : null;
    } catch { return null; }
}
const save = (a: LicenceAgreement) => { localStorage.setItem(KEY, JSON.stringify(a)); return a; };

/** True when this computer has no tick for the CURRENT licence version (first launch, or the licence changed). */
export const needsLicenceTick = (): boolean => licenceAgreement()?.version !== LICENCE_VERSION;

/** The tick: dated now, current version, not yet on the account. */
export const agreeLicence = (): LicenceAgreement =>
    save({ version: LICENCE_VERSION, at: new Date().toISOString(), recorded: false, problem: null });

/** Puts the local agreement on the account (if not there yet). Never throws; a failure is kept as `problem`
 *  (shown in Settings) and retried on the next launch. */
export async function recordLicence(): Promise<LicenceAgreement | null> {
    const a = licenceAgreement();
    if (!a || a.recorded) return a;
    let problem: string;
    const token = await accountToken();
    if (!token) problem = 'not connected to your Story Town account';
    else {
        try {
            const res = await fetch(LICENCE_ROUTE, {
                method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ version: a.version, at: a.at }),
            });
            if (res.ok) return save({ ...a, recorded: true, problem: null });
            const b = await res.json().catch(() => ({})) as { error?: string };
            problem = b.error || `status ${res.status}`;
        } catch (err) { problem = `can't reach this copy's own server: ${(err as Error).message}`; }
    }
    return save({ ...a, problem });
}

/** Settings → the account section. */
export function licenceLine(a: LicenceAgreement | null): string {
    if (!a) return 'Licence: not agreed on this computer yet.';
    const line = `Licence agreed: ${a.at.slice(0, 10)} (${a.version}).`;
    return a.recorded ? line : `${line} Licence agreement not recorded on your account yet — will retry (${(a.problem ?? 'not tried yet').replace(/\.$/, '')}).`;
}
