'use client';

import { useEffect } from 'react';
import { getStoredLanguage, SUPPORTED_LANGUAGES } from '@/lib/language-store';

/**
 * Syncs <html lang="xx" dir="ltr|rtl"> on mount and when language changes.
 * Renders nothing — pure side-effect component.
 */
export default function HtmlLangSync() {
    useEffect(() => {
        const lang = getStoredLanguage() || 'en';
        const entry = SUPPORTED_LANGUAGES.find(l => l.code === lang);
        document.documentElement.lang = lang;
        document.documentElement.dir = entry?.direction || 'ltr';
    }, []);

    return null;
}
