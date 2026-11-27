'use client';

/* Dev-only harness: the real AD Settings tab + the real AD chat, no sign-in.
   For screenshots / click-tests of the AD work (thinking lines, settings).
   Never linked from the app; 404s outside development. */

import { useEffect } from 'react';
import { notFound } from 'next/navigation';
import ADSettingsTab from '@/components/settings/ADSettingsTab';
import { AssistantDirectorOverlay } from '@/components/assistant-director/AssistantDirectorOverlay';
import { useADConversationStore } from '@/stores/ad-conversation-store';

export default function DevADPage() {
    if (process.env.NODE_ENV !== 'development') notFound();
    useEffect(() => {
        const st = useADConversationStore.getState();
        st.openOverlay('converse');
    }, []);
    return (
        <div style={{ display: 'flex', gap: 24, padding: 24, minHeight: '100vh', background: 'var(--background)' }}>
            <div className="settings-panel admin-hub" style={{ position: 'relative', width: 560, maxHeight: 'none', transform: 'none' }}>
                <div className="settings-body"><ADSettingsTab /></div>
            </div>
            <AssistantDirectorOverlay />
        </div>
    );
}
