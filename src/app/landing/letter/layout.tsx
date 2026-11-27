import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
    title: 'Why I’m building Story Town — Story Town',
    description:
        "Why I’m building Story Town: an instrument to help storytellers keep control of what they make. A letter from Alejandro Rentería.",
    alternates: { canonical: 'https://storytown.us/letter' },
    openGraph: {
        title: 'Why I’m building Story Town — Story Town',
        description:
            "Why I’m building Story Town: an instrument to help storytellers keep control of what they make.",
        url: 'https://storytown.us/letter',
        siteName: 'Story Town',
        type: 'article',
    },
};

export default function LetterLayout({ children }: { children: ReactNode }) {
    return <>{children}</>;
}
