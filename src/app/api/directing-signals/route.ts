/* ═══════════════════════════════════════════════════════════════
   Directing Signals API — Beacon Endpoint

   Receives buffered directing signals via navigator.sendBeacon()
   during page unload, or via normal fetch with Authorization header.

   Method: POST only (sendBeacon sends POST)
   Body:   { signals: DirectingSignal[], accessToken?: string }
           OR: DirectingSignal[] (legacy format, requires Auth header)
   Auth:   REQUIRED — derives user_id from verified Supabase session.
           Accepts token from:
             1. Authorization: Bearer <token> header (normal fetch)
             2. body.accessToken (sendBeacon — can't set headers)
           Never trusts user_id from the request body.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkSignIn, cloudUnreachableResponse } from '@/lib/sign-in-check';

/**
 * Verify the Supabase session from the Authorization header OR body token.
 * sendBeacon can't set custom headers, so we accept the token in the body too.
 * Returns the verified user ID or null.
 */
async function getVerifiedUserId(request: NextRequest, bodyToken?: string): Promise<string | null | { unreachable: string }> {
    // Priority 1: Authorization header (normal fetch)
    const authHeader = request.headers.get('authorization');
    let token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

    // Priority 2: token in request body (sendBeacon path)
    if (!token && bodyToken) {
        token = bodyToken;
    }

    if (!token) return null;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) return null;

    // Use the ANON key (not service role) to verify the token. rec-never-silent: can't reach ≠ not signed in.
    const who = await checkSignIn(token, createClient(supabaseUrl, supabaseKey));
    if ('unreachable' in who) return { unreachable: who.detail };
    return 'no' in who ? null : who.user.id;
}

/** The user's own research choice (RLS: own row). Missing row, error or anything unclear = off. */
async function hasResearchConsent(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the route's own client; typed loosely on purpose
    supabase: { from: (table: string) => any },
    userId: string,
): Promise<boolean> {
    try {
        const { data, error } = await supabase.from('user_tiers').select('research_consent').eq('id', userId).maybeSingle();
        if (error) return false;
        return (data as { research_consent?: unknown } | null)?.research_consent === true;
    } catch {
        return false;
    }
}

export async function POST(request: NextRequest) {
    try {
        const raw = await request.json();

        // Support both formats:
        //   { signals: [...], accessToken: '...' }  — new (sendBeacon with auth)
        //   [...]                                     — legacy (requires Auth header)
        let signals: unknown[];
        let bodyToken: string | undefined;

        if (Array.isArray(raw)) {
            signals = raw;
        } else if (raw?.signals && Array.isArray(raw.signals)) {
            signals = raw.signals;
            bodyToken = typeof raw.accessToken === 'string' ? raw.accessToken : undefined;
        } else {
            return NextResponse.json({ ok: true, count: 0 });
        }

        if (signals.length === 0) {
            return NextResponse.json({ ok: true, count: 0 });
        }

        // ── Auth: require verified Supabase session ──
        const userId = await getVerifiedUserId(request, bodyToken);
        if (userId && typeof userId === 'object') return cloudUnreachableResponse(userId.unreachable);
        if (!userId) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Use ANON key with the user's verified token — RLS enforces row-level access.
        // NEVER use service-role key here.
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

        if (!url || !anonKey) {
            console.log(`[directing-signals] Received ${signals.length} signals (no Supabase configured)`);
            return NextResponse.json({ ok: true, count: signals.length, stored: false });
        }

        // Derive the token we actually verified (header or body)
        const authHeader = request.headers.get('authorization');
        const verifiedToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : bodyToken;

        const supabase = createClient(url, anonKey, {
            global: { headers: { Authorization: `Bearer ${verifiedToken}` } },
        });

        // Privacy (Authorship Phase 1 step 7): the content of a decision (shot state, what changed, the takes compared)
        // is stored ONLY for people who opted into research (user_tiers.research_consent; the 010 trigger copies it to
        // research_signals). Everyone else: the kind of decision, its ids and timing — no content. Their proof is the
        // authorship record on their own device (salted fingerprints). Consent unreadable = treated as off.
        const research = await hasResearchConsent(supabase, userId);

        const rows = (signals as Record<string, unknown>[]).map((s) => ({
            id: s.id,
            project_id: s.projectId,
            user_id: userId,  // ← from verified session, NEVER from request body
            scene_id: s.sceneId,
            shot_id: s.shotId,
            intent: s.intent,
            snapshot: research ? s.snapshot : {},
            delta: research ? (s.delta || null) : null,
            alternatives: research ? (s.alternatives || null) : null,
            timing: s.timing,
            created_at: s.createdAt
                ? new Date(s.createdAt as number).toISOString()
                : new Date().toISOString(),
        }));

        const { error } = await supabase
            .from('directing_signals')
            .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });

        if (error) {
            console.error('[directing-signals] Insert error:', error.message);
            return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }

        return NextResponse.json({ ok: true, count: rows.length, stored: true });
    } catch (err) {
        console.error('[directing-signals] Parse error:', err);
        return NextResponse.json({ ok: false, error: 'Invalid payload' }, { status: 400 });
    }
}
