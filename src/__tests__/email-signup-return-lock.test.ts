import { afterEach, describe, expect, it } from 'vitest';
import { emailConfirmRedirect } from '@/lib/auth';
import { rememberReturnTo } from '@/lib/return-to';

// Owner 2026-11-27: "Create a free account" by EMAIL must land on the /account/new checkpoint, not in the app.
describe('email sign-up confirmation link keeps the way back', () => {
    afterEach(() => sessionStorage.clear());
    it('?next=/account/new rides in the link', () => {
        expect(emailConfirmRedirect('https://app.storytown.us', '?next=%2Faccount%2Fnew'))
            .toBe('https://app.storytown.us/?next=%2Faccount%2Fnew');
    });
    it('the remembered spot (sessionStorage) rides in the link', () => {
        rememberReturnTo('/account/new');
        expect(emailConfirmRedirect('https://app.storytown.us', '')).toBe('https://app.storytown.us/?next=%2Faccount%2Fnew');
    });
    it('nothing remembered → the site, as before; outside paths are refused', () => {
        expect(emailConfirmRedirect('https://app.storytown.us', '')).toBe('https://app.storytown.us');
        expect(emailConfirmRedirect('https://app.storytown.us', '?next=%2F%2Fevil.com')).toBe('https://app.storytown.us');
    });
});
