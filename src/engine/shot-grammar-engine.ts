/* ═══════════════════════════════════════════════════════════════
   V0.2 Compatibility Stub — Shot Grammar Engine
   
   The original shot-grammar-engine was removed in the v0.2
   clean sweep. This stub preserves the type exports and
   provides no-op implementations so that dependent modules
   (rebuild-shots.ts, slvd-client.ts) continue to compile.
   ═══════════════════════════════════════════════════════════════ */

import type { StoryScene, Shot } from '@/lib/types';

// ─── Types ─── (preserved from original)

export interface ShotSkeleton {
    shotNumber: number;
    sceneId: number;
    beatIndex?: number;
    shotType: string;
    durationSeconds: number;
}

export interface SceneResult {
    sceneIndex: number;
    beats: {
        beatIndex: number;
        beatType: string;
        lines: { type: string; text: string }[];
    }[];
}

export interface DirectingStyle {
    label: string;
    description: string;
}

export type DirectingStyleId = string;

export interface SLVDSentence {
    id: string;
    shots: { scale: string; subject: string; motionHint: string; durationSeconds: number }[];
    fallback: boolean;
    fallbackReason?: string;
}

// ─── Constants ───

export const SHOT_DURATIONS: Record<string, number> = {
    establishing: 4,
    wide: 3,
    medium: 3,
    close: 2,
    reaction: 2,
    insert: 2,
    'over-shoulder': 3,
    tracking: 4,
    transition: 2,
    hold: 3,
};

export const DIRECTING_STYLES: Record<string, DirectingStyle> = {
    classical: { label: 'Classical', description: 'Traditional master-shot coverage' },
    handheld: { label: 'Handheld', description: 'Documentary-style handheld camera' },
    minimal: { label: 'Minimal', description: 'Sparse, contemplative coverage' },
};

// ─── No-op Implementations ───

export function processAllScenes(
    _scenes: { sceneIndex: number; heading: string; lines: any[] }[],
    _style: DirectingStyle,
): { skeletons: ShotSkeleton[]; sceneResults: SceneResult[] } {
    return { skeletons: [], sceneResults: [] };
}

export function processStoryScenes(
    _scenes: StoryScene[],
    _style: DirectingStyle,
): { skeletons: ShotSkeleton[] } {
    return { skeletons: [] };
}

export function buildShotsFromDecomposition(
    _sentences: SLVDSentence[],
    _startShotNumber: number,
): { shots: Shot[]; fallbackSentenceIds: string[] } {
    return { shots: [], fallbackSentenceIds: _sentences.filter(s => s.fallback).map(s => s.id) };
}
