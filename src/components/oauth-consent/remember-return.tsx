'use client';

/* Our door: a signed-out visitor is sent to "/" to sign in (the block's `signInPath`, with ?next=). Google sign-in
   drops that query on its round trip, so the spot is also kept the app's own way (return-to.ts) — "/" sends them back. */

import { useEffect } from 'react';
import { rememberReturnTo } from '@/lib/return-to';

export default function RememberReturn() {
    useEffect(() => { rememberReturnTo(`${window.location.pathname}${window.location.search}`); }, []);
    return null;
}
