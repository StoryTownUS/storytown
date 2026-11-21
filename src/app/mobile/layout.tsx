import type { Metadata, Viewport } from 'next';
import './mobile.css';

export const metadata: Metadata = {
    title: 'Story Town — Open Thought',
    description: 'Capture ideas anywhere. Commit to your story.',
    manifest: '/manifest.json',
    appleWebApp: {
        capable: true,
        statusBarStyle: 'black-translucent',
        title: 'Story Town',
    },
    icons: {
        icon: '/icons/icon-192.png',
        apple: '/icons/apple-touch-icon.png',
    },
};

export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    maximumScale: 1,
    userScalable: false,
    viewportFit: 'cover',
    themeColor: '#131620',
};

export default function MobileLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className="mobile-shell">
            {children}
        </div>
    );
}
