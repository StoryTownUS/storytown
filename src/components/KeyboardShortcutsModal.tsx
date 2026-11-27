'use client';

import React, { useEffect, useState } from 'react';

/**
 * App-wide keyboard shortcuts reference modal.
 * Triggered by pressing `?` when not in an input field.
 *
 * For the video editor's own shortcuts dialog, see:
 *   components/editor/dialogs/shortcuts-dialog.tsx
 */

interface ShortcutEntry {
    keys: string[];      // e.g. ['⌘', 'Enter']
    description: string;
    section: string;
}

const SHORTCUTS: ShortcutEntry[] = [
    // ── Navigation ──
    { section: 'Navigation', keys: ['→'], description: 'Next step' },
    { section: 'Navigation', keys: ['←'], description: 'Previous step' },
    { section: 'Navigation', keys: ['?'], description: 'Toggle this panel' },

    // ── Wizard ──
    { section: 'Wizard', keys: ['⌘', 'Enter'], description: 'Generate concepts' },
    { section: 'Wizard', keys: ['⌘', 'S'], description: 'Save project to disk' },

    // ── Visual Builder ──
    { section: 'Visual Builder', keys: ['Click image'], description: 'Open lightbox' },
    { section: 'Visual Builder', keys: ['Esc'], description: 'Close lightbox' },

    // ── Video Editor ──
    { section: 'Video Editor', keys: ['Space'], description: 'Play / Pause' },
    { section: 'Video Editor', keys: ['←'], description: 'Previous frame' },
    { section: 'Video Editor', keys: ['→'], description: 'Next frame' },
    { section: 'Video Editor', keys: ['↑'], description: 'Previous edit point' },
    { section: 'Video Editor', keys: ['↓'], description: 'Next edit point' },
    { section: 'Video Editor', keys: ['Esc'], description: 'Deselect clip' },
];

export default function KeyboardShortcutsModal() {
    const [open, setOpen] = useState(false);

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
            if (isInput) return;

            if (e.key === '?' || (e.shiftKey && e.key === '/')) {
                e.preventDefault();
                setOpen((prev) => !prev);
            }
            if (e.key === 'Escape' && open) {
                setOpen(false);
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [open]);

    if (!open) return null;

    const sections = [...new Set(SHORTCUTS.map((s) => s.section))];

    return (
        <div className="kbd-overlay" onClick={() => setOpen(false)}>
            <div className="kbd-modal" onClick={(e) => e.stopPropagation()}>
                <div className="kbd-modal-header">
                    <h2>⌨️ Keyboard Shortcuts</h2>
                    <button className="kbd-close" onClick={() => setOpen(false)} aria-label="Close">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                <div className="kbd-body">
                    {sections.map((section) => (
                        <div key={section} className="kbd-section">
                            <h3 className="kbd-section-title">{section}</h3>
                            <div className="kbd-list">
                                {SHORTCUTS.filter((s) => s.section === section).map((shortcut, i) => (
                                    <div key={i} className="kbd-row">
                                        <span className="kbd-desc">{shortcut.description}</span>
                                        <span className="kbd-keys">
                                            {shortcut.keys.map((k, ki) => (
                                                <React.Fragment key={ki}>
                                                    {ki > 0 && <span className="kbd-plus">+</span>}
                                                    <kbd className="kbd-key">{k}</kbd>
                                                </React.Fragment>
                                            ))}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>

                <div className="kbd-footer">
                    <span>Press <kbd className="kbd-key">?</kbd> to toggle · <kbd className="kbd-key">Esc</kbd> to close</span>
                </div>
            </div>
        </div>
    );
}
