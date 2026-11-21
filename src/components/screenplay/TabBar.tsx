'use client';

/* ═══════════════════════════════════════════════════════════════
   TabBar — Version tab strip for condensed screenplay versions.
   
   This is a state-driven CONTROL SURFACE, not passive UI.
   It defines intent (switch, close, use-version) but never owns logic.
   
   Rule: Never add hooks or store connections here.
   All behavior is controlled from ScreenplayEditor via onAction.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayTab } from '@/stores/screenplay-store';

export type TabBarAction =
    | { type: 'switch'; tabId: string }
    | { type: 'close';  tabId: string }
    | { type: 'use' };

interface TabBarProps {
    tabs: ScreenplayTab[];
    activeTabId: string;
    isRedigesting: boolean;
    onAction: (action: TabBarAction) => void;
}

export default function TabBar({ tabs, activeTabId, isRedigesting, onAction }: TabBarProps) {
    if (tabs.length <= 1) return null;

    return (
        <div className="spe-tab-bar">
            {tabs.map(tab => (
                <button
                    key={tab.id}
                    className={`spe-tab ${activeTabId === tab.id ? 'spe-tab--active' : ''}`}
                    onClick={() => {
                        if (activeTabId !== tab.id) {
                            onAction({ type: 'switch', tabId: tab.id });
                        }
                    }}
                >
                    <span className="spe-tab-label">{tab.label}</span>
                    {tab.id !== 'original' && (
                        <span
                            className="spe-tab-close"
                            onClick={(e) => {
                                e.stopPropagation();
                                onAction({ type: 'close', tabId: tab.id });
                            }}
                            title="Close tab"
                        >
                            ×
                        </span>
                    )}
                </button>
            ))}
            {/* ── Use This Version button ── */}
            {activeTabId !== 'original' && (
                <button
                    className="spe-use-version-btn"
                    onClick={() => onAction({ type: 'use' })}
                    disabled={isRedigesting}
                    title="Apply this condensed version to the pipeline — extracts new scenes and clears stale beats/shots"
                >
                    {isRedigesting ? '⏳ Applying…' : '✓ Use This Version'}
                </button>
            )}
        </div>
    );
}
