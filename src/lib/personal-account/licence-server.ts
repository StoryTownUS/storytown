/* Server side of the licence agreement (licence.ts). Two halves, one route (app/api/personal-account/licence):
   - this computer (personal copy): `licenceText()` = the LICENSE shown in-app, read-only;
   - the live site: `recordOnAccount()` writes the person's agreement into THEIR Supabase user_metadata
     (`licence_accepted`, no table, no migration). The personal copy reaches it through forwardToAccount. */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

/** The public copy ships the licence as /LICENSE; this private repo keeps that text in scripts/release (its own
 *  /LICENSE is the private one). The release script drops scripts/release/*.txt, so the public copy reads /LICENSE. */
export async function licenceText(root: string = process.cwd()): Promise<string> {
    for (const p of ['scripts/release/LICENSE-public.txt', 'LICENSE']) {
        try { return await readFile(join(root, p), 'utf8'); } catch { /* next */ }
    }
    throw new Error('The licence file (LICENSE) is missing from this copy.');
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Live site: user_metadata.licence_accepted = { version, at (when they ticked), recorded_at (server time) }.
 *  Supabase merges user_metadata keys, so the person's name etc. stay. */
export async function recordOnAccount(userId: string, raw: unknown): Promise<NextResponse> {
    const b = (raw ?? {}) as { version?: unknown; at?: unknown };
    if (typeof b.version !== 'string' || !b.version || b.version.length > 80) return NextResponse.json({ error: 'version required' }, { status: 400 });
    if (typeof b.at !== 'string' || !ISO.test(b.at)) return NextResponse.json({ error: 'at must be an ISO date' }, { status: 400 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ error: "Story Town can't record it right now (server setting missing)" }, { status: 503 });
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const licence_accepted = { version: b.version, at: b.at, recorded_at: new Date().toISOString() };
    const { error } = await sb.auth.admin.updateUserById(userId, { user_metadata: { licence_accepted } });
    if (error) return NextResponse.json({ error: `Story Town couldn't record it: ${error.message}` }, { status: 502 });
    return NextResponse.json({ ok: true, licence_accepted });
}
