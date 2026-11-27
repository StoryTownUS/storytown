'use client';

/**
 * StoryRowMenu — the ⋯ row menu used by the compact (side-panel) Beats + Treatment editors.
 * Same house menu look as every right-click menu (.st-ctx / .st-ctx-item). Each item calls the
 * editor's own existing handler (no second copy of any action).
 */

import React from 'react';
import {
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';

export interface StoryRowMenuItem {
    label: string;
    onSelect: () => void;
    /** Draw a separator above this item. */
    separatorBefore?: boolean;
    danger?: boolean;
}

export default function StoryRowMenu({ items, title = 'More' }: { items: StoryRowMenuItem[]; title?: string }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    className="ws-row-menu-btn"
                    title={title}
                    aria-label={title}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                        background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', lineHeight: 1,
                        color: 'inherit', opacity: 0.6, fontFamily: 'var(--font-sans)', fontSize: 14,
                    }}
                >
                    ⋯
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="st-ctx">
                {items.map((it) => (
                    <React.Fragment key={it.label}>
                        {it.separatorBefore && <DropdownMenuSeparator className="st-ctx-sep" />}
                        <DropdownMenuItem
                            className="st-ctx-item"
                            onSelect={() => it.onSelect()}
                            style={it.danger ? { color: '#f87171' } : undefined}
                        >
                            {it.label}
                        </DropdownMenuItem>
                    </React.Fragment>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
