/* ═══════════════════════════════════════════════════════════════
   /api/observability/guests  — owner-only admin API for the guest pass
   (KEY-G1/G1b, budget model, owner change 2026-11-05 18:50).
   ───────────────────────────────────────────────────────────────
   Owner check FIRST (src/lib/observability/owner.ts) — anyone else /
   signed out gets the SAME plain 404 as the rest of /observability.
   Only then the service-role client reads/writes guest_passes,
   guest_spend_log, guest_keys and (read-only) auth.users.

   GET  → { ok, guests: [{userId,label,active,budgetCents,spentCents,
             createdAt,email,lastUsedAt}],
             keys: [{provider, masked, updatedAt}] }
          (guest_keys.key_cipher is NEVER decrypted or returned here.
          KEY-G1b fix: `masked` used to be built off the CIPHERTEXT's
          last 4 chars, which has nothing to do with the real key —
          it now reads guest_keys.key_last4, which setKey fills from
          the real key BEFORE encrypting.)

   POST body: { action, ... }
     - 'makeGuest'   { userId, label? }      → KEY-G1b rename of createPass.
                        Inserts the guest_passes row ONLY if one doesn't
                        already exist for this userId — never resets an
                        existing guest's spent_cents/budget_cents. Also
                        upserts user_tiers.research_consent = true for
                        that user (column from migration 010).
     - 'setActive'   { userId, active }       → toggle a pass on/off
     - 'addBudget'   { userId, cents }        → RAISE budget_cents by `cents`
                        (a top-up, logged to guest_spend_log kind:'admin' as
                        a negative `cents` so the running total nets out)
     - 'setKey'      { provider, key }        → encrypt + upsert guest_keys
     - 'removeKey'   { provider }             → delete a guest_keys row

     GIVE PRO (owner 2026-11-18 — owner by hand only, NO AD door; logic in
     src/lib/observability/pro-gift-server.ts, every write read back):
     - 'searchAccounts' { query }             → { accounts } (email contains, max 25, every user)
     - 'giveProGift'    { userId, until }     → { account, changedDate } (until = YYYY-MM-DD, NY end of day)
     - 'endProGift'     { userId }            → { account } (back to Free; nothing deleted)
     GET also returns { gifts, giftsError } (a failed gifts read never hides the guests).

   KEY-G1b: every action above writes ONE guest_spend_log row of kind
   'admin' (cents 0 for setActive/makeGuest/keys; addBudget keeps its own
   negative-cents top-up row). setKey/removeKey log ONLY the provider name
   (user_id is NULL for these — they're not tied to one guest), never the key.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOwnerRequest, notFoundResponse, ownerServiceClient } from '@/lib/observability/owner';
import { encryptGuestKey, maskGuestKey, lastFourOf } from '@/lib/studio-bridge/guest-pass';
import { isGuestProviderId, GUEST_PROVIDERS } from '@/lib/guest-pass-providers';
import { searchAccounts, giveProGift, endProGift, listGifts } from '@/lib/observability/pro-gift-server';

/** Media storage bucket (src/lib/media-cloud.ts's BUCKET — same name, kept local
 *  here because that module is browser-oriented and imports `getSupabase()`, not
 *  the service-role client this owner-only route needs). Layout: {userId}/... */
const MEDIA_BUCKET = 'media';

/** 16+ chars, letters+digits, no look-alikes (O/0, l/1/I) — KEY-G1d C1/C2. */
function generateGuestPassword(): string {
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = crypto.getRandomValues(new Uint32Array(20));
    let out = '';
    for (const b of bytes) out += alphabet[b % alphabet.length];
    return out.slice(0, 20);
}

/** Next free "Guest N" label — N = (count of existing guest labels matching "Guest \d+") + 1. */
function nextGuestLabel(existingLabels: string[]): string {
    let max = 0;
    for (const label of existingLabels) {
        const m = /^Guest (\d+)$/.exec(label.trim());
        if (m) max = Math.max(max, Number(m[1]));
    }
    return `Guest ${max + 1}`;
}

export const dynamic = 'force-dynamic';

function ownerError(status: number, error: string) {
    return NextResponse.json({ ok: false, error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** One audit row per admin action. userId is null for a global key action. */
async function logAdminAction(
    svc: { sb: SupabaseClient },
    opts: { userId?: string | null; cents?: number; provider?: string },
) {
    await svc.sb.from('guest_spend_log').insert({
        user_id: opts.userId ?? null,
        cents: opts.cents ?? 0,
        kind: 'admin',
        provider: opts.provider ?? null,
    });
}

export async function GET(req: NextRequest) {
    if (!(await isOwnerRequest(req))) return notFoundResponse(req);

    const svc = ownerServiceClient();
    if ('error' in svc) return ownerError(500, svc.error);

    const [{ data: passes, error: passErr }, { data: keys, error: keyErr }, { data: lastUsedRows }, gifts] = await Promise.all([
        svc.sb.from('guest_passes').select('user_id, label, active, budget_cents, spent_cents, created_at').order('created_at', { ascending: false }),
        svc.sb.from('guest_keys').select('provider, key_last4, updated_at'),
        svc.sb.from('guest_spend_log').select('user_id, at').eq('kind', 'usage').order('at', { ascending: false }),
        listGifts(svc.sb),
    ]);
    if (passErr) return ownerError(502, `Reading guest_passes failed: ${passErr.message}`);
    if (keyErr) return ownerError(502, `Reading guest_keys failed: ${keyErr.message}`);

    // Latest 'usage' row per user_id — lastUsedRows is already newest-first.
    const lastUsedByUser = new Map<string, string>();
    for (const row of (lastUsedRows ?? []) as { user_id: string | null; at: string }[]) {
        if (row.user_id && !lastUsedByUser.has(row.user_id)) lastUsedByUser.set(row.user_id, row.at);
    }

    // email per guest — one admin lookup per row (guest lists are small; no N+1 concern here).
    const emailByUser = new Map<string, string | null>();
    await Promise.all((passes ?? []).map(async (p) => {
        try {
            const { data } = await svc.sb.auth.admin.getUserById(p.user_id);
            emailByUser.set(p.user_id, data?.user?.email ?? null);
        } catch {
            emailByUser.set(p.user_id, null);
        }
    }));

    return NextResponse.json({
        ok: true,
        guests: (passes ?? []).map((p) => ({
            userId: p.user_id, label: p.label, active: p.active,
            budgetCents: p.budget_cents, spentCents: p.spent_cents, createdAt: p.created_at,
            email: emailByUser.get(p.user_id) ?? null,
            lastUsedAt: lastUsedByUser.get(p.user_id) ?? null,
        })),
        // KEY-G1b: masked from key_last4 (the REAL key's last 4), set by setKey — never
        // the ciphertext's last 4, which was the bug.
        keys: (keys ?? []).map((k) => ({ provider: k.provider, masked: `••••${k.key_last4 ?? '????'}`, updatedAt: k.updated_at })),
        gifts: gifts.ok ? gifts.gifts : [],
        giftsError: gifts.ok ? null : gifts.error,
    }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
    if (!(await isOwnerRequest(req))) return notFoundResponse(req);

    const svc = ownerServiceClient();
    if ('error' in svc) return ownerError(500, svc.error);

    let body: Record<string, unknown>;
    try {
        body = await req.json();
    } catch {
        return ownerError(400, 'Invalid JSON body.');
    }
    const action = body.action;

    if (action === 'makeGuest') {
        const userId = String(body.userId || '');
        if (!userId) return ownerError(400, 'userId is required.');
        const label = typeof body.label === 'string' ? body.label : 'Guest';

        // KEY-G1b: insert ONLY if missing — never reset an existing guest's
        // spent_cents/budget_cents by re-running makeGuest on them.
        const { data: existing } = await svc.sb.from('guest_passes').select('user_id').eq('user_id', userId).maybeSingle();
        if (!existing) {
            const { error } = await svc.sb.from('guest_passes').insert({ user_id: userId, label, budget_cents: 2000, active: true, spent_cents: 0 });
            if (error) return ownerError(502, `makeGuest failed: ${error.message}`);
        }

        // KEY-G1b: upsert user_tiers.research_consent = true (migration 010 column;
        // user_tiers' primary key is `id` = auth user id, not `user_id`).
        const { error: consentErr } = await svc.sb.from('user_tiers').upsert({ id: userId, research_consent: true }, { onConflict: 'id' });
        if (consentErr) return ownerError(502, `makeGuest research_consent upsert failed: ${consentErr.message}`);

        await logAdminAction(svc, { userId });
        return NextResponse.json({ ok: true });
    }

    if (action === 'setActive') {
        const userId = String(body.userId || '');
        if (!userId) return ownerError(400, 'userId is required.');
        const active = Boolean(body.active);
        const { error } = await svc.sb.from('guest_passes').update({ active }).eq('user_id', userId);
        if (error) return ownerError(502, `setActive failed: ${error.message}`);
        await logAdminAction(svc, { userId });
        return NextResponse.json({ ok: true });
    }

    if (action === 'addBudget') {
        const userId = String(body.userId || '');
        const addCents = Number(body.cents);
        if (!userId || !Number.isFinite(addCents) || addCents <= 0) return ownerError(400, 'userId and a positive cents are required.');
        const { data: current, error: readErr } = await svc.sb.from('guest_passes').select('budget_cents').eq('user_id', userId).maybeSingle<{ budget_cents: number }>();
        // obs-buttons: never 404 after the owner check — guests-actions reads a 404 as "not the owner".
        if (readErr) return ownerError(502, `Reading the guest's budget failed: ${readErr.message}`);
        if (!current) return ownerError(400, 'No guest pass for that userId.');
        const { error } = await svc.sb.from('guest_passes').update({ budget_cents: current.budget_cents + addCents }).eq('user_id', userId);
        if (error) return ownerError(502, `addBudget failed: ${error.message}`);
        // Negative cents = a top-up, so summing guest_spend_log.cents still nets to net spend.
        await logAdminAction(svc, { userId, cents: -addCents });
        return NextResponse.json({ ok: true });
    }

    if (action === 'setKey') {
        const provider = String(body.provider || '');
        const key = String(body.key || '');
        if (!provider || !key) return ownerError(400, 'provider and key are required.');
        // KEY-G1d A2: reject a provider id that isn't in the ONE guest-pass list
        // (guest-pass-providers.ts) — otherwise a typo'd/legacy provider string would
        // silently write a guest_keys row no route's GUEST_PROVIDER_TO_ENV ever reads.
        if (!isGuestProviderId(provider)) {
            return ownerError(400, `Unknown guest key provider "${provider}". Known: ${GUEST_PROVIDERS.map((p) => p.id).join(', ')}.`);
        }
        const key_cipher = encryptGuestKey(key);
        const key_last4 = lastFourOf(key);
        const { error } = await svc.sb.from('guest_keys').upsert({ provider, key_cipher, key_last4, updated_at: new Date().toISOString() });
        if (error) return ownerError(502, `setKey failed: ${error.message}`);
        // KEY-G1b: logs the PROVIDER NAME only — never the key, not even masked.
        await logAdminAction(svc, { provider });
        return NextResponse.json({ ok: true, masked: maskGuestKey(key) });
    }

    if (action === 'removeKey') {
        const provider = String(body.provider || '');
        if (!provider) return ownerError(400, 'provider is required.');
        if (!isGuestProviderId(provider)) {
            return ownerError(400, `Unknown guest key provider "${provider}". Known: ${GUEST_PROVIDERS.map((p) => p.id).join(', ')}.`);
        }
        const { error } = await svc.sb.from('guest_keys').delete().eq('provider', provider);
        if (error) return ownerError(502, `removeKey failed: ${error.message}`);
        await logAdminAction(svc, { provider });
        return NextResponse.json({ ok: true });
    }

    // ── GIVE PRO (owner 2026-11-18): owner by hand only ──
    if (action === 'searchAccounts') {
        const r = await searchAccounts(svc.sb, String(body.query ?? ''));
        if (!r.ok) return ownerError(r.status, r.error);
        return NextResponse.json({ ok: true, accounts: r.accounts });
    }
    if (action === 'giveProGift' || action === 'endProGift') {
        const userId = String(body.userId || '');
        const r = action === 'giveProGift'
            ? await giveProGift(svc.sb, userId, String(body.until ?? ''))
            : await endProGift(svc.sb, userId);
        if (!r.ok) return ownerError(r.status, r.error);
        await logAdminAction(svc, { userId });
        return NextResponse.json(r);
    }

    // ── KEY-G1d Part C: "Add guest" from the same page the owner sets keys on ──
    if (action === 'createGuest') {
        const email = String(body.email || '').trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            await logAdminAction(svc, { cents: 0 });
            return ownerError(400, 'A valid email is required.');
        }
        const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim() : undefined;

        // Does this email already have an account?
        let existingUserId: string | null = null;
        try {
            // Supabase admin has no "get by email" filter server-side pre-v2.40 — page through.
            let page = 1;
            while (!existingUserId) {
                const { data, error } = await svc.sb.auth.admin.listUsers({ page, perPage: 200 });
                if (error) return ownerError(502, `createGuest: listing users failed: ${error.message}`);
                const hit = data.users.find((u) => (u.email ?? '').toLowerCase() === email.toLowerCase());
                if (hit) { existingUserId = hit.id; break; }
                if (data.users.length < 200) break; // last page
                page += 1;
            }
        } catch (err) {
            return ownerError(502, `createGuest: listing users failed: ${err instanceof Error ? err.message : String(err)}`);
        }

        const { data: existingLabels } = await svc.sb.from('guest_passes').select('label');
        const nextLabel = label || nextGuestLabel(((existingLabels ?? []) as { label: string }[]).map((r) => r.label));

        if (existingUserId) {
            // Email already has an account → make THAT account a guest (same as makeGuest).
            const { data: existingPass } = await svc.sb.from('guest_passes').select('user_id').eq('user_id', existingUserId).maybeSingle();
            if (!existingPass) {
                const { error } = await svc.sb.from('guest_passes').insert({ user_id: existingUserId, label: nextLabel, budget_cents: 2000, active: true, spent_cents: 0 });
                if (error) return ownerError(502, `createGuest failed: ${error.message}`);
            }
            const { error: consentErr } = await svc.sb.from('user_tiers').upsert({ id: existingUserId, research_consent: true }, { onConflict: 'id' });
            if (consentErr) return ownerError(502, `createGuest research_consent upsert failed: ${consentErr.message}`);
            await logAdminAction(svc, { userId: existingUserId });
            return NextResponse.json({ ok: true, userId: existingUserId, label: nextLabel, existed: true });
        }

        // New email → create the auth user with a strong generated password.
        const password = generateGuestPassword();
        const { data: created, error: createErr } = await svc.sb.auth.admin.createUser({ email, password, email_confirm: true });
        if (createErr || !created?.user) {
            return ownerError(502, `createGuest: account creation failed: ${createErr?.message ?? 'no user returned'}`);
        }
        const newUserId = created.user.id;

        const { error: passErr } = await svc.sb.from('guest_passes').insert({ user_id: newUserId, label: nextLabel, budget_cents: 2000, active: true, spent_cents: 0 });
        if (passErr) return ownerError(502, `createGuest: account was created but guest_passes insert failed (${passErr.message}). userId=${newUserId}`);
        const { error: consentErr } = await svc.sb.from('user_tiers').upsert({ id: newUserId, research_consent: true }, { onConflict: 'id' });
        if (consentErr) return ownerError(502, `createGuest: account was created but research_consent upsert failed (${consentErr.message}). userId=${newUserId}`);

        // Password is returned ONCE, here, and never logged / stored / put in guest_spend_log.
        await logAdminAction(svc, { userId: newUserId });
        return NextResponse.json({ ok: true, userId: newUserId, label: nextLabel, existed: false, password });
    }

    if (action === 'resetGuestPassword') {
        const userId = String(body.userId || '');
        if (!userId) return ownerError(400, 'userId is required.');
        const { data: pass } = await svc.sb.from('guest_passes').select('user_id').eq('user_id', userId).maybeSingle();
        if (!pass) return ownerError(400, 'Only guest accounts can have their password reset here.');

        const password = generateGuestPassword();
        const { error } = await svc.sb.auth.admin.updateUserById(userId, { password });
        if (error) return ownerError(502, `resetGuestPassword failed: ${error.message}`);

        await logAdminAction(svc, { userId });
        return NextResponse.json({ ok: true, userId, password });
    }

    // ── KEY-G1d Part D: delete a guest's WHOLE account ──
    if (action === 'deleteGuest') {
        const userId = String(body.userId || '');
        if (!userId) return ownerError(400, 'userId is required.');
        const { data: pass } = await svc.sb.from('guest_passes').select('user_id').eq('user_id', userId).maybeSingle();
        if (!pass) return ownerError(400, 'Only guest accounts can be deleted here.');

        let projectsRemoved = 0;
        let filesRemoved = 0;
        const sb = svc.sb; // capture narrowed client — closures below lose the union narrowing otherwise

        // 1) Media files in storage — recursively list+remove everything under {userId}/.
        try {
            async function collect(prefix: string, out: string[]): Promise<void> {
                const { data, error } = await sb.storage.from(MEDIA_BUCKET).list(prefix, { limit: 1000 });
                if (error) throw error;
                for (const entry of data ?? []) {
                    if (entry.id) out.push(`${prefix}/${entry.name}`);
                    else await collect(`${prefix}/${entry.name}`, out);
                }
            }
            const files: string[] = [];
            await collect(userId, files);
            for (let i = 0; i < files.length; i += 100) {
                const batch = files.slice(i, i + 100);
                const { error } = await svc.sb.storage.from(MEDIA_BUCKET).remove(batch);
                if (error) return ownerError(502, `deleteGuest: failed removing media files (${error.message}). Nothing else was deleted — the guest account is still intact.`);
                filesRemoved += batch.length;
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err);
            return ownerError(502, `deleteGuest: failed listing media files (${msg}). Nothing was deleted — the guest account is still intact.`);
        }

        // 2) Projects (public.projects.user_id).
        try {
            const { data: projRows, error: countErr } = await svc.sb.from('projects').select('id').eq('user_id', userId);
            if (countErr) return ownerError(502, `deleteGuest: failed reading projects (${countErr.message}). Media files (${filesRemoved}) were already removed — the account and its DB rows are still intact.`);
            projectsRemoved = (projRows ?? []).length;
            if (projectsRemoved > 0) {
                const { error: delErr } = await svc.sb.from('projects').delete().eq('user_id', userId);
                if (delErr) return ownerError(502, `deleteGuest: failed deleting projects (${delErr.message}). Media files (${filesRemoved}) were removed, but the account and its project rows are still intact.`);
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err);
            return ownerError(502, `deleteGuest: failed deleting projects (${msg}). Media files (${filesRemoved}) were removed, but the account is still intact.`);
        }

        // 3) Keep guest_spend_log rows for the money record — null the FK, not delete the rows.
        const { error: logErr } = await svc.sb.from('guest_spend_log').update({ user_id: null }).eq('user_id', userId);
        if (logErr) return ownerError(502, `deleteGuest: failed detaching spend log rows (${logErr.message}). Media files (${filesRemoved}) and projects (${projectsRemoved}) were removed, but the account is still intact.`);

        // 4) directing_signals — no ON DELETE CASCADE on user_id (supabase/migrations/directing_signals.sql),
        // so auth.admin.deleteUser below would fail with an FK violation for any guest who used the directing tools.
        let signalsRemoved = 0;
        const { data: signalRows, error: signalsCountErr } = await svc.sb.from('directing_signals').select('id').eq('user_id', userId);
        if (signalsCountErr) return ownerError(502, `deleteGuest: failed reading directing_signals (${signalsCountErr.message}). Media files (${filesRemoved}) and projects (${projectsRemoved}) were removed, but the account is still intact.`);
        signalsRemoved = (signalRows ?? []).length;
        if (signalsRemoved > 0) {
            const { error: signalsDelErr } = await svc.sb.from('directing_signals').delete().eq('user_id', userId);
            if (signalsDelErr) return ownerError(502, `deleteGuest: failed deleting directing_signals (${signalsDelErr.message}). Media files (${filesRemoved}) and projects (${projectsRemoved}) were removed, but the account is still intact.`);
        }

        // 5) The guest_passes row itself.
        const { error: passDelErr } = await svc.sb.from('guest_passes').delete().eq('user_id', userId);
        if (passDelErr) return ownerError(502, `deleteGuest: failed deleting the guest_passes row (${passDelErr.message}). Media files (${filesRemoved}), projects (${projectsRemoved}), and directing signals (${signalsRemoved}) were removed, but the account is still intact.`);

        // 6) The auth user itself — last, since every row above referenced it.
        const { error: userDelErr } = await svc.sb.auth.admin.deleteUser(userId);
        if (userDelErr) return ownerError(502, `deleteGuest: deleted media (${filesRemoved}), projects (${projectsRemoved}), directing signals (${signalsRemoved}), and the guest_passes row, but auth.admin.deleteUser failed (${userDelErr.message}) — the account login still exists.`);

        await logAdminAction(svc, { cents: 0 });
        return NextResponse.json({ ok: true, removed: { projects: projectsRemoved, files: filesRemoved, signals: signalsRemoved } });
    }

    return ownerError(400, `Unknown action "${String(action)}".`);
}
