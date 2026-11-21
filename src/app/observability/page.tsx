/* /observability — owner-only (AD-O1b). Not linked from any menu, not indexed.
   The owner check is on the server, in GET /api/observability/ad (src/lib/observability/owner.ts);
   this page is an empty shell until that route says yes, and renders Next's 404 when it says no. */

import type { Metadata } from 'next';
import ObservabilityClient from './ObservabilityClient';

export const metadata: Metadata = {
    title: 'Story Town',
    robots: { index: false, follow: false },
};

export default function ObservabilityPage() {
    return <ObservabilityClient />;
}
