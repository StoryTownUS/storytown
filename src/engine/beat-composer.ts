/* V0.2 Stub — Beat Composer (removed in clean sweep) */

export interface ComposedBeat {
    id: string;
    beatIndex: number;
    composedOrder: number;
    action: string;
    subject: string;
    description: string;
    narrativeRole: string;
    momentType: string;
    emotion: string;
    visualWeight: number;
    photoId: string;
    score: number;
}

export interface SuggestedFill {
    narrativeRole: string;
    suggestedDescription: string;
    momentType: string;
    reason: string;
    suggestion: string;
    confidence: number;
}
