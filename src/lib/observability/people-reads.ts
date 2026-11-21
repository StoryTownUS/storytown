/* ═══════════════════════════════════════════════════════════════
   People reads (OBS-2, shared by OBS-3) — SERVER ONLY. The extras the
   People tab and "Where the AD struggles" both need, read with the
   service-role client AFTER the owner check: project names
   (projects.title), the research switch (user_tiers.research_consent)
   and the OWNER's own name. Each returns { error } on a failed read so
   the route says why (never a silent "name not saved").
   Moved here unchanged from the conversations route (OBS-3).
   ═══════════════════════════════════════════════════════════════ */

import type { SupabaseClient } from '@supabase/supabase-js';
import { UUID_RE } from '@/lib/assistant-director/ad-metrics';

type SB = SupabaseClient;
const IN_CHUNK = 200;

/** project id → saved title (`projects.title`). Only real ids are asked (the column is a uuid). */
export async function readProjectNames(sb: SB, ids: string[]): Promise<{ map: Map<string, string> } | { error: string }> {
    const map = new Map<string, string>();
    const ask = ids.filter((id) => UUID_RE.test(id));
    for (let i = 0; i < ask.length; i += IN_CHUNK) {
        const { data, error } = await sb.from('projects').select('id,title').in('id', ask.slice(i, i + IN_CHUNK));
        if (error) { console.error(`[observability] reading projects failed: ${error.message}`); return { error: error.message }; }
        for (const r of (data ?? []) as { id: string; title: string | null }[]) if (typeof r.title === 'string' && r.title.trim()) map.set(r.id, r.title.trim());
    }
    return { map };
}

/** user id → research on/off (`user_tiers.research_consent`; no row = off, the column's default). */
export async function readResearch(sb: SB, ids: string[]): Promise<{ map: Map<string, boolean> } | { error: string }> {
    const map = new Map<string, boolean>();
    const ask = ids.filter((id) => UUID_RE.test(id));
    for (let i = 0; i < ask.length; i += IN_CHUNK) {
        const chunk = ask.slice(i, i + IN_CHUNK);
        const { data, error } = await sb.from('user_tiers').select('id,research_consent').in('id', chunk);
        if (error) { console.error(`[observability] reading user_tiers failed: ${error.message}`); return { error: error.message }; }
        for (const id of chunk) map.set(id, false);
        for (const r of (data ?? []) as { id: string; research_consent: boolean | null }[]) map.set(r.id, r.research_consent === true);
    }
    return { map };
}

/** The OWNER's own name only (auth metadata) — never anyone else's. */
export async function readOwnerName(sb: SB, ownerId: string): Promise<{ name: string | null } | { error: string }> {
    try {
        const { data, error } = await sb.auth.admin.getUserById(ownerId);
        if (error) return { error: error.message };
        const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
        const name = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && !!v.trim());
        return { name: name?.trim() ?? null };
    } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
    }
}
