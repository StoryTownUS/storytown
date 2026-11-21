/* V0.2 Stub — Grammar Types (removed in clean sweep) */

export interface DirectingStyle {
    label: string;
    description: string;
}

export type DirectingStyleId = string;

export const DIRECTING_STYLES: Record<string, DirectingStyle> = {
    classical: { label: 'Classical', description: 'Traditional master-shot coverage' },
    handheld: { label: 'Handheld', description: 'Documentary-style handheld camera' },
    minimal: { label: 'Minimal', description: 'Sparse, contemplative coverage' },
};
