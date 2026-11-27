/* V0.2 Stub — Frame Context (removed in clean sweep) */

import type { Shot } from '@/lib/types';

export interface FrameContext {
    shotIndex: number;
    characterPlacements?: any[];
    [key: string]: any;
}

export function buildFrameContext(
    _shot: Shot,
    _shotIndex: number,
    _bibles: any,
    _framing: string,
): FrameContext | null {
    return null;
}

export function logShotTrace(
    _frameCtx: FrameContext,
    _provider: string,
    _prompt: string,
): void {
    // No-op — shot tracing removed in v0.2
}
