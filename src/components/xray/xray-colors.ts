/* The five X-Ray colours (handoff §8), in StoryTown's palette. Meanings never change.
   Moved out of XRayMap.tsx (run-map-4) so the owner's Run map uses the SAME values — import, never copy. */
import type { XRayStatus } from '@/lib/xray/xray-data';

export const STATUS_COLORS: Record<XRayStatus, { color: string; word: string; meaning: string }> = {
    green: { color: '#34d399', word: 'live', meaning: 'Seen running in a recorded session' },
    yellow: { color: '#f2c94c', word: 'not seen yet', meaning: 'Wired into the app, not yet seen running' },
    gray: { color: '#7b8494', word: 'looks unused', meaning: 'Static analysis finds it unreachable. A label, never a reason to delete' },
    blue: { color: '#5b7cfa', word: 'outside services', meaning: 'Services outside StoryTown: AI makers, Supabase, the GPU server' },
    purple: { color: '#a78bfa', word: 'planned', meaning: 'Planned research systems, not built yet' },
};
