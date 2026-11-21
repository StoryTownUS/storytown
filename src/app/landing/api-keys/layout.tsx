import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
    title: 'Bring your own keys — get API keys for AI filmmaking — Story Town',
    description:
        'Free step-by-step guide to getting your own AI provider API keys: Google (Gemini, Veo, Imagen), OpenAI, Anthropic, fal.ai, and more. You pay providers directly, at cost. No login required.',
    alternates: { canonical: 'https://storytown.us/api-keys' },
    openGraph: {
        title: 'Bring your own keys — get API keys for AI filmmaking',
        description:
            'Free, no-login guide to getting your own AI provider API keys. You pay providers directly, at cost — with or without Story Town.',
        url: 'https://storytown.us/api-keys',
        siteName: 'Story Town',
        type: 'article',
    },
};

export default function ApiKeysLayout({ children }: { children: ReactNode }) {
    return <>{children}</>;
}
