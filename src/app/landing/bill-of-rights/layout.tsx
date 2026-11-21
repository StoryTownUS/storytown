import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
    title: "The Creator's Bill of Rights — Story Town",
    description:
        'Nine non-negotiable promises Story Town makes to every creator: bring your own keys, your data is yours, your work is portable, no margin on your AI spend, and more.',
    alternates: { canonical: 'https://storytown.us/bill-of-rights' },
    openGraph: {
        title: "The Creator's Bill of Rights — Story Town",
        description:
            'Nine non-negotiable promises Story Town makes to every creator. They are in the standing rules of the company.',
        url: 'https://storytown.us/bill-of-rights',
        siteName: 'Story Town',
        type: 'article',
    },
};

export default function BillOfRightsLayout({ children }: { children: ReactNode }) {
    return <>{children}</>;
}
