/* V0.2 Stub — Sentence Decomposer (removed in clean sweep) */

export interface DecomposerOptions {
    pacing: 'slow' | 'moderate' | 'fast';
    directingStyle: string;
}

interface SentencePlan {
    id: string;
    text: string;
    shotBudget: number;
}

export function decomposeScenes(
    _sceneInputs: { sceneId: string; actionText: string }[],
    _options: DecomposerOptions,
): SentencePlan[] {
    // Stub: return empty — forces SLVD to use template fallback
    return [];
}
