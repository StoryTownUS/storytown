'use client';

/* Coverage C13: the side-panel button at the end of the header icon row — the SAME button the
   Writer's Room uses (ScreenplayEditor's sidePanelButton: app-header-icon-btn, Muybridge's
   Properties icon mirrored because the panel opens on the RIGHT, shows what the click will do).
   The page puts it in the header with <HeaderRight>. */

import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';

export default function SidePanelButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
    return (
        <button
            className={`app-header-icon-btn${open ? ' app-header-icon-btn--on' : ''}`}
            onClick={onToggle}
            title={open ? 'Hide the side panel' : 'Show the side panel (Shots, Floor plan, Rules, Film Rules)'}
            aria-pressed={open}
            data-coverage-side-panel-button=""
        >
            <span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>
                <IconlyHoverIcon
                    gif={open ? ICONLY_PICKS.propertiesClose.gif : ICONLY_PICKS.propertiesOpen.gif}
                    png={open ? ICONLY_PICKS.propertiesClose.png : ICONLY_PICKS.propertiesOpen.png}
                    size={15}
                />
            </span>
        </button>
    );
}
