/* Server side of the personal copy's account (runs in THIS computer's Next server, never on the live site).
   Forwards to our live server / our Supabase Auth so the browser never needs CORS on them. The account token is
   passed through as it came (Authorization header), never stored, never logged. Can't reach → 503 + plain words. */

import { NextResponse } from 'next/server';
import { accountAuthUrl, accountUrl, oauthClientId } from './config';

const unreachable = (where: string, err: unknown) =>
    NextResponse.json({ error: `can't reach ${where} (${(err as Error)?.message ?? 'offline'})` }, { status: 503 });

async function relay(res: Response): Promise<NextResponse> {
    const text = await res.text();
    return new NextResponse(text, { status: res.status, headers: { 'Content-Type': res.headers.get('content-type') || 'application/json' } });
}

/** POST the browser's body to the same path on our live server, with the account token (personal mode only). */
export async function forwardToAccount(request: Request, path: string): Promise<NextResponse> {
    const auth = request.headers.get('authorization');
    if (!auth?.startsWith('Bearer ')) return NextResponse.json({ error: 'Not signed in to a Story Town account' }, { status: 401 });
    const body = await request.text();
    let res: Response;
    try {
        res = await fetch(`${accountUrl()}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth }, body });
    } catch (err) { return unreachable('Story Town', err); }
    return relay(res);
}

const TOKEN_FIELDS: Record<string, string[]> = {
    authorization_code: ['code', 'redirect_uri', 'code_verifier'],
    refresh_token: ['refresh_token'],
};

/** POST /auth/v1/oauth/token as a PUBLIC client (form body + client_id, no secret) — Supabase docs, "Token exchange". */
export async function tokenExchange(raw: Record<string, unknown>): Promise<NextResponse> {
    const grant = typeof raw.grant_type === 'string' ? raw.grant_type : '';
    const fields = TOKEN_FIELDS[grant];
    if (!fields) return NextResponse.json({ error: 'grant_type must be authorization_code or refresh_token' }, { status: 400 });
    let clientId: string;
    try { clientId = oauthClientId(); } catch (err) { return NextResponse.json({ error: (err as Error).message }, { status: 400 }); }
    const form = new URLSearchParams({ grant_type: grant, client_id: clientId });
    for (const f of fields) {
        if (typeof raw[f] !== 'string' || !raw[f]) return NextResponse.json({ error: `${f} required` }, { status: 400 });
        form.set(f, raw[f] as string);
    }
    let res: Response;
    try {
        res = await fetch(`${accountAuthUrl()}/auth/v1/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    } catch (err) { return unreachable('Story Town sign-in', err); }
    return relay(res);
}

/** GET /auth/v1/oauth/userinfo — "is this token still a Story Town account?" (the connected check). */
export async function userInfo(request: Request): Promise<NextResponse> {
    const auth = request.headers.get('authorization');
    if (!auth?.startsWith('Bearer ')) return NextResponse.json({ error: 'Not signed in to a Story Town account' }, { status: 401 });
    let res: Response;
    try {
        res = await fetch(`${accountAuthUrl()}/auth/v1/oauth/userinfo`, { headers: { Authorization: auth } });
    } catch (err) { return unreachable('Story Town sign-in', err); }
    return relay(res);
}
