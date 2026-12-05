'use client';

import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { User, Session } from '@supabase/supabase-js';
import { identifyUser, resetUser, trackEvent } from '@/lib/posthog';
import { initUserScope, migrateAnonToUser, personalScopeId } from '@/lib/user-storage';
import { resetRepository } from '@/lib/repository';
import { refreshGuestPassStatus } from '@/lib/guest-pass-client';
import { isGiftActive } from '@/lib/pro-gift';
import { isPersonalMode, PERSONAL_USER_ID } from '@/lib/personal-mode';
import { bounceUrl, peekReturnTo, readReturnTo } from '@/lib/return-to';
import { writePageSessionCookie } from '@/lib/page-session-cookie';

/** Where the sign-up confirmation email's link lands: the site + the remembered spot (if any). */
export function emailConfirmRedirect(origin: string, search: string): string {
    const back = readReturnTo(search) ?? peekReturnTo();
    return back ? `${origin}${bounceUrl(back)}` : origin;
}

/** Cloudflare Turnstile site key — the robot check on email sign-in / sign-up (owner 2026-11-27). Unset, or the
 *  personal copy (it signs in through the live site) → null = no widget, nothing changes. Supabase Auth checks the
 *  token itself once CAPTCHA is enabled in Supabase → Auth → Attack Protection. */
export function turnstileSiteKey(): string | null {
    if (isPersonalMode()) return null;
    return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null;
}

/** Personal mode: the local user's shape. Only `id` is real — at runtime it is the signed-in account's scope
 *  (user-storage.ts personalScopeId, owner 2026-11-27); this constant's 'personal' is the old shared scope. */
export const PERSONAL_USER = {
    id: PERSONAL_USER_ID,
    aud: 'personal',
    app_metadata: { provider: 'personal' },
    user_metadata: {}, // no name: a proof's credit is asked for (Settings → Authorship), never invented
    created_at: '1970-01-01T00:00:00.000Z',
} as User;

/** user_tiers.tier. 'pro' = Job 50; 'solo'/'studio' are legacy and map to Pro (src/lib/plans.ts planFor). */
export type UserTier = 'free' | 'pro' | 'solo' | 'studio';

interface AuthState {
    user: User | null;
    session: Session | null;
    tier: UserTier;
    /** user_tiers.pro_storage_gb (10/50/100, Job 53). null = not read / unknown → planFor uses 10 GB. */
    proStorageGb: number | null;
    /** Why the stop couldn't be read (e.g. migration 011 not applied). Shown on the Plan tab. */
    proStorageError: string | null;
    /** GIVE PRO (migration 029): the live gift's end (ISO), null = no live gift. A passed date = Free at once
     *  (the tier reads 'free' too — the DB's hourly sweep catches up later). */
    giftUntil: string | null;
    /** The one-time "Storytown gave you Pro" notice is due (given, live, not yet OK'd). */
    giftNoticeDue: boolean;
    /** Why the gift couldn't be read (e.g. migration 029 not run). Shown on the Plan tab. */
    giftError: string | null;
    /** Re-read tier + storage stop from user_tiers (after Stripe sends the user back, Job 54).
     *  Resolves to the tier read ('free' when signed out or unreadable). */
    refreshTier: () => Promise<UserTier>;
    /** The plan is KNOWN (owner 2026-11-29): the tier read has answered, or there is no user, or personal mode.
     *  false = still reading → every plan door WAITS (horse / loading line), never shows "upgrade" or hides a paid button. */
    planKnown: boolean;
    /** The tier read itself failed (network / database): said plainly, never a silent fall back to Free. */
    tierError: string | null;
    loading: boolean;
    signInWithGoogle: () => Promise<void>;
    /** captchaToken = the Turnstile answer (turnstileSiteKey() set); Supabase checks it. */
    signInWithEmail: (email: string, password: string, captchaToken?: string) => Promise<{ error: string | null }>;
    signUpWithEmail: (email: string, password: string, captchaToken?: string) => Promise<{ error: string | null }>;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
    user: null,
    session: null,
    tier: 'free',
    proStorageGb: null,
    proStorageError: null,
    giftUntil: null,
    giftNoticeDue: false,
    giftError: null,
    refreshTier: async () => 'free',
    planKnown: false,
    tierError: null,
    loading: true,
    signInWithGoogle: async () => {},
    signInWithEmail: async () => ({ error: null }),
    signUpWithEmail: async () => ({ error: null }),
    signOut: async () => {},
});

export function useAuth() {
    return useContext(AuthContext);
}



export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [tier, setTier] = useState<UserTier>('free');
    const [proStorageGb, setProStorageGb] = useState<number | null>(null);
    const [proStorageError, setProStorageError] = useState<string | null>(null);
    const [giftUntil, setGiftUntil] = useState<string | null>(null);
    const [giftNoticeDue, setGiftNoticeDue] = useState(false);
    const [giftError, setGiftError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [planKnown, setPlanKnown] = useState(false);
    const [tierError, setTierError] = useState<string | null>(null);
    /** Whose plan the last read was for (a token refresh for the same user keeps the known plan). */
    const lastTierUser = useRef<string | null>(null);

    // Fetch user tier from Supabase
    const fetchTier = useCallback(async (userId: string): Promise<UserTier> => {
        let read: UserTier = 'free';
        let readError: string | null = null;
        try {
            const { data, error } = await supabase
                .from('user_tiers')
                .select('tier')
                .eq('id', userId)
                .single();

            if (!error && data?.tier) read = data.tier as UserTier;
            // PGRST116 = no row yet = a Free account (not a failure). Anything else = the read failed: say so.
            else if (error && error.code !== 'PGRST116') readError = error.message || 'the plan read failed';
        } catch (err) {
            read = 'free';
            readError = err instanceof Error ? err.message : String(err);
        }
        if (readError) console.error('[auth] Could not read your plan (user_tiers.tier):', readError);
        // Pro storage stop (Job 53, migration 011) — a SEPARATE read so a missing column never
        // breaks the tier. Failure is loud (console + proStorageError, shown on the Plan tab);
        // the quota then falls back to the 10 GB minimum (planFor), never more.
        try {
            const { data, error } = await supabase
                .from('user_tiers')
                .select('pro_storage_gb')
                .eq('id', userId)
                .maybeSingle();
            if (error) throw new Error(error.message);
            setProStorageGb(typeof data?.pro_storage_gb === 'number' ? data.pro_storage_gb : null);
            setProStorageError(null);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[auth] Could not read your Pro storage size (user_tiers.pro_storage_gb):', msg);
            setProStorageGb(null);
            setProStorageError(msg);
        }
        // GIVE PRO (migration 029) — a SEPARATE read like the storage stop, loud on failure. A gift whose date
        // passed counts as Free here at once (only a live gift or a payment keeps Pro).
        try {
            const { data, error } = await supabase
                .from('user_tiers')
                .select('pro_gift_until, pro_gift_given_at, pro_gift_seen_at')
                .eq('id', userId)
                .maybeSingle();
            if (error) throw new Error(error.message);
            const until = (data?.pro_gift_until as string | null | undefined) ?? null;
            const live = isGiftActive(until);
            if (until && !live) read = 'free';
            setGiftUntil(live ? until : null);
            setGiftNoticeDue(live && !!data?.pro_gift_given_at && !data?.pro_gift_seen_at);
            setGiftError(null);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[auth] Could not read your Pro gift (user_tiers.pro_gift_until):', msg);
            setGiftUntil(null);
            setGiftNoticeDue(false);
            setGiftError(msg);
        }
        setTier(read);
        setTierError(readError);
        setPlanKnown(true);
        return read;
    }, []);

    // Listen for auth state changes
    useEffect(() => {
        // Personal mode: one local user, Pro unlocked (it is their own computer), no cloud, nothing to listen to.
        if (isPersonalMode()) {
            // One person, one account (owner 2026-11-27): the scope is the signed-in account (no account = the gate's
            // welcome screen, scope 'anon').
            const id = personalScopeId() ?? 'anon';
            initUserScope(id);
            resetRepository();
            setUser({ ...PERSONAL_USER, id });
            setTier('pro');
            setPlanKnown(true);
            setLoading(false);
            return;
        }

        // Get initial session
        supabase.auth.getSession().then(({ data: { session: s } }) => {
            setSession(s);
            writePageSessionCookie(s?.access_token); // middleware's page gate for /dev, /observability
            setUser(s?.user ?? null);
            initUserScope(s?.user?.id ?? null);
            if (s?.user) {
                lastTierUser.current = s.user.id;
                fetchTier(s.user.id);
                resetRepository();
                // Sweep any orphaned anon-scoped data into this user's scope BEFORE cloud migration
                migrateAnonToUser(s.user.id).catch(() => {});
                import('@/lib/idb-to-supabase-migration').then(m => m.migrateIdbToSupabase(s.user.id)).catch(() => {});
                import('@/lib/media-cloud').then(m => m.initCloudSync()).catch(() => {});
                // KEY-G1c B1: so getProviderConfig() can hide "add a key" for a guest from the first render.
                refreshGuestPassStatus().catch(() => {});
            } else setPlanKnown(true); // signed out: nothing to read
            setLoading(false);
        });

        // Subscribe to changes
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
            setSession(s);
            writePageSessionCookie(s?.access_token);
            setUser(s?.user ?? null);
            initUserScope(s?.user?.id ?? null);
            if (s?.user) {
                // A different account signed in: its plan is unknown until its own read answers.
                if (s.user.id !== lastTierUser.current) setPlanKnown(false);
                lastTierUser.current = s.user.id;
                fetchTier(s.user.id);
                // Reset repository so next access uses SupabaseRepository
                resetRepository();
                // Sweep orphaned anon data into this user's scope
                migrateAnonToUser(s.user.id).catch(() => {});
                // One-time migration: push local IDB projects to cloud
                import('@/lib/idb-to-supabase-migration').then(m => m.migrateIdbToSupabase(s.user.id)).catch(() => {});
                import('@/lib/media-cloud').then(m => m.initCloudSync()).catch(() => {});
                // KEY-G1c B1: same spot — refresh the cached guest-pass status on every sign-in.
                refreshGuestPassStatus().catch(() => {});
                // Identify user in PostHog
                identifyUser(s.user.id, {
                    email: s.user.email,
                    name: s.user.user_metadata?.full_name,
                    provider: s.user.app_metadata?.provider,
                });
            } else {
                lastTierUser.current = null;
                setTier('free');
                setTierError(null);
                setPlanKnown(true);
                setProStorageGb(null);
                setProStorageError(null);
                setGiftUntil(null);
                setGiftNoticeDue(false);
                setGiftError(null);
                resetRepository();
                resetUser();
            }
            setLoading(false);
        });

        return () => subscription.unsubscribe();
    }, [fetchTier]);

    const refreshTier = useCallback(async (): Promise<UserTier> => {
        if (isPersonalMode()) return 'pro';
        const { data: { session: s } } = await supabase.auth.getSession();
        return s?.user ? fetchTier(s.user.id) : 'free';
    }, [fetchTier]);

    const signInWithGoogle = useCallback(async () => {
        await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: window.location.origin,
            },
        });
    }, []);

    const signInWithEmail = useCallback(async (email: string, password: string, captchaToken?: string) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password, ...(captchaToken ? { options: { captchaToken } } : {}) });
        return { error: error?.message ?? null };
    }, []);

    const signUpWithEmail = useCallback(async (email: string, password: string, captchaToken?: string) => {
        const { error } = await supabase.auth.signUp({
            email,
            password,
            // The confirm link opens in a NEW tab (sessionStorage gone), so the way back rides in the link itself:
            // e.g. "Create a free account" from a personal copy → /?next=/account/new → the "Not you?" checkpoint,
            // never straight into the app (owner 2026-11-27). Not on the redirect allow-list → Supabase uses the
            // Site URL (= the old behaviour), so this can only help.
            options: { emailRedirectTo: emailConfirmRedirect(window.location.origin, window.location.search), ...(captchaToken ? { captchaToken } : {}) },
        });
        return { error: error?.message ?? null };
    }, []);

    const signOut = useCallback(async () => {
        if (isPersonalMode()) return; // no account to leave — the sign-out door is hidden in personal mode
        trackEvent('user_signed_out');
        resetUser();
        // Owner 2026-11-03: sign-out KEEPS the account's keys (they stay locked to this account, never
        // reach another person). Removing them is the user's own choice: Settings → "Remove my keys…".
        await supabase.auth.signOut();
        setUser(null);
        setSession(null);
        lastTierUser.current = null;
        setTier('free');
        setTierError(null);
        setPlanKnown(true);
        setProStorageGb(null);
        setProStorageError(null);
        setGiftUntil(null);
        setGiftNoticeDue(false);
        setGiftError(null);
    }, []);

    return (
        <AuthContext.Provider value={{ user, session, tier, proStorageGb, proStorageError, giftUntil, giftNoticeDue, giftError, refreshTier, planKnown, tierError, loading, signInWithGoogle, signInWithEmail, signUpWithEmail, signOut }}>
            {children}
        </AuthContext.Provider>
    );
}
