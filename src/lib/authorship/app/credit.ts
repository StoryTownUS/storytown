/* "Your credit" (owner, Nov 5 2026): how the creator's name appears on proofs and film pages — a real name, a studio
   or a handle. One place: Settings → Authorship. Stored on the account (Supabase user_metadata.credit_name; no
   migration). Defaults to the account's name; NEVER the email. Each proof signs the credit as it is that moment. */

export interface AccountLike { user_metadata?: Record<string, unknown> | null }

export const CREDIT_MAX = 80;

/** Personal mode (no account): the credit lives on this computer instead of user_metadata. */
const PERSONAL_CREDIT_KEY = 'storytown-personal-credit';
const personal = async () => (await import('@/lib/personal-mode')).isPersonalMode();

/** The credit to sign: the creator's choice, else the account's name. null = ask for one. */
export function creditOf(user: AccountLike | null | undefined): string | null {
    const m = user?.user_metadata ?? {};
    for (const k of ['credit_name', 'full_name', 'name']) {
        const v = m[k];
        if (typeof v === 'string' && v.trim()) return v.trim().slice(0, CREDIT_MAX);
    }
    return null;
}

/** Why a typed credit can't be used (null = fine). */
export function creditProblem(name: string): string | null {
    const t = name.trim();
    if (!t) return 'Type a name, a studio or a handle';
    if (t.length > CREDIT_MAX) return `Keep it under ${CREDIT_MAX} characters`;
    if (/[\u0000-\u001f\u007f]/.test(t)) return 'Remove the hidden characters';
    if (/@.+\.[a-z]{2,}$/i.test(t)) return "That looks like an email — credits are public, so use a name or handle";
    return null;
}

/** Saves the credit on the account (browser). Throws the real reason. */
export async function saveCredit(name: string): Promise<string> {
    const problem = creditProblem(name);
    if (problem) throw new Error(problem);
    if (await personal()) { localStorage.setItem(PERSONAL_CREDIT_KEY, name.trim()); return name.trim(); }
    const { getSupabase } = await import('@/lib/supabase');
    const { error } = await getSupabase().auth.updateUser({ data: { credit_name: name.trim() } });
    if (error) throw new Error(`Your credit wasn't saved: ${error.message}`);
    return name.trim();
}

/** The signed-in account's credit (browser). */
export async function currentCredit(): Promise<string | null> {
    if (await personal()) {
        // Personal copy: the one typed here, else the Story Town account's name (never its email).
        const { storedAccount } = await import('@/lib/personal-account/account');
        return creditOf({ user_metadata: { credit_name: localStorage.getItem(PERSONAL_CREDIT_KEY), full_name: storedAccount()?.name } });
    }
    const { getSupabase } = await import('@/lib/supabase');
    const { data } = await getSupabase().auth.getUser();
    return creditOf(data.user);
}
