'use client';

/**
 * HeaderCenterSlot — Portal mechanism for the unified AppHeader center zone.
 *
 * Any component can push content into the AppHeader center zone by wrapping
 * it in <HeaderCenter>. When the component unmounts, the slot clears automatically.
 *
 * Usage (consumer — e.g. ScreenplayEditor, StoryChat):
 *   <HeaderCenter>
 *     <MyContextualControls />
 *   </HeaderCenter>
 *
 * Usage (in AppHeader):
 *   const { content } = useHeaderSlot();
 *   <div className="app-header-center">{content}</div>
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

/* ─── State shape ─── */

interface HeaderSlotState {
    content: React.ReactNode;
    setContent: (node: React.ReactNode) => void;
    clearContent: () => void;
    /** Right slot: a page's own icon at the END of the header icon row (e.g. side-panel toggle). */
    right: React.ReactNode;
    setRight: (node: React.ReactNode) => void;
    clearRight: () => void;
}

/* ─── Context ─── */

const HeaderSlotContext = createContext<HeaderSlotState>({
    content: null,
    setContent: () => {},
    clearContent: () => {},
    right: null,
    setRight: () => {},
    clearRight: () => {},
});

/* ─── Provider — place once at or near the layout root ─── */

export function HeaderSlotProvider({ children }: { children: React.ReactNode }) {
    const [content, setContentState] = useState<React.ReactNode>(null);
    const [right, setRightState] = useState<React.ReactNode>(null);

    const setContent = useCallback((node: React.ReactNode) => setContentState(node), []);
    const clearContent = useCallback(() => setContentState(null), []);
    const setRight = useCallback((node: React.ReactNode) => setRightState(node), []);
    const clearRight = useCallback(() => setRightState(null), []);

    return (
        <HeaderSlotContext.Provider value={{ content, setContent, clearContent, right, setRight, clearRight }}>
            {children}
        </HeaderSlotContext.Provider>
    );
}

/* ─── useHeaderSlot — consumed by AppHeader ─── */

export function useHeaderSlot(): Pick<HeaderSlotState, 'content' | 'right'> {
    const ctx = useContext(HeaderSlotContext);
    return { content: ctx.content, right: ctx.right };
}

/* ─── HeaderCenter — push content from any child component ─── */

/**
 * Wrap content with <HeaderCenter> to render it in the AppHeader center zone.
 * Automatically clears on unmount.
 */
export function HeaderCenter({ children }: { children: React.ReactNode }) {
    const { setContent, clearContent } = useContext(HeaderSlotContext);

    useEffect(() => {
        setContent(children);
        return () => clearContent();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Re-push when children identity changes
    useEffect(() => {
        setContent(children);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [children]);

    return null;
}

/** Put a page's own icon at the END of the header icon row. Clears on unmount. */
export function HeaderRight({ children }: { children: React.ReactNode }) {
    const { setRight, clearRight } = useContext(HeaderSlotContext);
    useEffect(() => {
        setRight(children);
        return () => clearRight();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        setRight(children);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [children]);
    return null;
}
