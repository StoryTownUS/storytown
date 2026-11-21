'use client';

/* Look Space, standalone door (/look — also reachable from Muybridge's 🎨).
   The primary home is the Story Bible's Visual DNA overlay; this route
   renders the same open canvas full-page. */

import LookSpaceCanvas from '@/components/look/LookSpaceCanvas';

export default function LookPage() {
    return (
        <div style={{ height: '100vh' }}>
            <LookSpaceCanvas />
        </div>
    );
}
