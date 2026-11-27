'use client';
/* ═══════════════════════════════════════════════════════════════
   Assistant Director icon — our own redraw of Iconly's "Ai brain 2" with the
   letters as "AD" (approved by the owner 2026-10-17, "almost perfect" after the
   two-movement timing fix). OURS — ships regardless of the Iconly licence.
   Draft/measurements: ~/StoryTown/internal/ad-icon-draft.html.

   Static at rest; plays its two-part animation (letters lead, head follows)
   ONCE per hover, same rule as every other animated icon app-wide.
   ═══════════════════════════════════════════════════════════════ */

const HEAD_PATH = 'M5.8 21.4V16.6C5.8 15.6 5.5 14.9 5.1 14.1C4.4 12.9 4 11.3 3.95 9.8C3.9 5.9 7.3 2.65 11.6 2.65C15.4 2.65 17.9 5.4 18.2 8.6L18.5 11.4L19.7 14.1C19.8 14.4 19.5 14.8 19.2 14.9L18.2 15.4V18C18.2 18.6 17.7 19.1 17.1 19.1H14.6C14.2 19.1 13.9 19.4 13.9 19.8V21.4';
const LETTER_A_PATH = 'M7.3 12.2 9.25 7.2 11.2 12.2M7.95 10.6h2.6';
const LETTER_D_PATH = 'M12.7 7.2v5h.85c1.4 0 2.5-1.1 2.5-2.5s-1.1-2.5-2.5-2.5z';

export function AssistantDirectorIcon({ size = 15, playing = false }: { size?: number; playing?: boolean }) {
  return (
    <svg
      className={`ad-icon${playing ? ' ad-icon--play' : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
    >
      <g className="ad-icon__hd">
        <path className="ad-icon__head" d={HEAD_PATH} />
      </g>
      <g className="ad-icon__lt">
        <path className="ad-icon__txt" d={LETTER_A_PATH} />
        <path className="ad-icon__txt" d={LETTER_D_PATH} />
      </g>
    </svg>
  );
}
