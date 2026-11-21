/* ─── Studio Bridge — free tools that run on the user's own computer ─── */
/*
 * Owner decision (2026-11-05): the board lists EVERY AI the app uses, including the free ones that
 * run in the browser (no key, nothing leaves the computer). They don't go through route() — there
 * is no maker to call — but they live here so the board, the AD and "what can my keys run" are
 * complete. Model facts are read from each tool's own pinned model constant (one source).
 */

import type { Capability } from './types';
import { CUTOUT_MODEL } from '@/lib/cut-out-free';
import { DEPTH_MODEL } from '@/lib/depth';
import { OBJECT_MODEL } from '@/lib/object-select';
import { REMOVE_MODEL } from '@/lib/remove-fill';

export interface LocalTool {
    id: string;
    /** Plain tool name the user sees. */
    tool: string;
    /** Closest Bridge capability (so "can I cut this out?" finds it), or null when none fits. */
    capability: Capability | null;
    model: string;
    licence: string;
}

export const LOCAL_TOOLS: LocalTool[] = [
    { id: 'local-cut-out', tool: 'Cut out (free)', capability: 'remove-background', model: CUTOUT_MODEL.name, licence: CUTOUT_MODEL.licence },
    { id: 'local-remove', tool: 'Remove object (free)', capability: 'inpaint', model: REMOVE_MODEL.name, licence: REMOVE_MODEL.licence },
    { id: 'local-object-select', tool: 'Select object', capability: null, model: OBJECT_MODEL.name, licence: OBJECT_MODEL.licence },
    { id: 'local-depth', tool: 'Depth', capability: null, model: DEPTH_MODEL.name, licence: DEPTH_MODEL.licence },
];
