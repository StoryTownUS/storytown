'use client';

/* AD-W1 · The welcome entrance on an empty project (owner-approved mockup
   ~/StoryTown/internal/mockups/ad-welcome-entrance.html). Storyi artwork, the question, two doors, one
   plain line. Minimal: no boxes beyond the two doors. Styles: ad-window.css (.ad-welcome*). */

import React from 'react';
import { WELCOME_ART_SRC } from './ad-welcome';

/** `replyLine` (AD-F13): the AD's last reply in this chat (e.g. "Made and opened Star3 Empty."), one plain line
 *  under the question, so the welcome never hides what the AD said. None → the welcome is exactly as before. */
export function ADWelcome({ onWrite, onGenerate, replyLine }: { onWrite: () => void; onGenerate: () => void; replyLine?: string | null }) {
    return (
        <div className="ad-welcome">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="ad-welcome-art" src={WELCOME_ART_SRC} alt="Storyi" draggable={false} />
            <div className="ad-welcome-ask">Welcome. What are we making today?</div>
            {replyLine ? <div className="ad-welcome-reply">{replyLine}</div> : null}
            <div className="ad-welcome-doors">
                <button type="button" className="ad-welcome-door" onClick={onWrite}>
                    <span className="ad-welcome-door-title">Start writing</span>
                    <span className="ad-welcome-door-sub">Start with the story: write, shape it, plan every shot. The full road from idea to film.</span>
                    <span className="ad-welcome-door-to">→ Writer&apos;s room</span>
                </button>
                <button type="button" className="ad-welcome-door" onClick={onGenerate}>
                    <span className="ad-welcome-door-title">Start generating</span>
                    <span className="ad-welcome-door-sub">Jump straight in. Make pictures, video and sound from nothing, or from your own files.</span>
                    <span className="ad-welcome-door-to">→ Muybridge</span>
                </button>
            </div>
            <div className="ad-welcome-line">Have an idea, a script or notes? Just type it or share it below.</div>
        </div>
    );
}
