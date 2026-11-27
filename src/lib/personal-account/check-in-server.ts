/* Server half of the personal copy's update check (update-check.ts), LIVE SITE only. Same shape as
   licence-server.ts recordOnAccount: the person's Supabase user_metadata, no table, no migration.
   The personal copy reaches it through forwardToAccount (app/api/personal-account/check-in). */

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { APP_VERSION } from '@/lib/version';

/** Live site: user_metadata.personal_copy = { version, last_opened (server time) }. Supabase merges user_metadata
 *  keys, so ONLY personal_copy is sent — licence_accepted, name etc. stay.
 *  `latest` = the live site's own APP_VERSION: the public copy is cut from the same main, so what runs here is the
 *  newest copy a person can get. */
export async function recordCheckIn(userId: string, raw: unknown): Promise<NextResponse> {
    const b = (raw ?? {}) as { version?: unknown };
    if (typeof b.version !== 'string' || !b.version || b.version.length > 40) return NextResponse.json({ error: 'version required (at most 40 characters)' }, { status: 400 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ error: "Story Town can't record it right now (server setting missing)" }, { status: 503 });
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const personal_copy = { version: b.version, last_opened: new Date().toISOString() };
    const { error } = await sb.auth.admin.updateUserById(userId, { user_metadata: { personal_copy } });
    if (error) return NextResponse.json({ error: `Story Town couldn't record it: ${error.message}` }, { status: 502 });
    return NextResponse.json({ ok: true, latest: APP_VERSION, recorded: personal_copy });
}
