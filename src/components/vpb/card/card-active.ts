'use client';
import { createContext, useContext } from 'react';

/** Is THIS card the one that may mount a real <video>? (hovered or selected — set by canvas-speed's
 *  `withCanvasSpeed`). Default true = not on the canvas. Lives here so CardMedia and canvas-speed share it without a cycle. */
export const CardActiveContext = createContext(true);
export const useCardActive = () => useContext(CardActiveContext);

/** True inside the Properties bar (CardPanel.tsx draws the selected card's OWN component there, owner GO 2026-11-14):
 *  ToolCardShell draws its settings as a panel, and a kind skips its mount-time work (a pending job's resume runs on
 *  the canvas card only — never twice). Default false = on the canvas. */
export const InCardPanelContext = createContext(false);
export const useInCardPanel = () => useContext(InCardPanelContext);
