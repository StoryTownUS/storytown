/* V0.2 Stub — Turning Points (removed in clean sweep) */

export interface TurningPointAnalysis {
    points: TurningPoint[];
    arcType: string;
    confidence: number;
}

export interface TurningPoint {
    sceneIndex: number;
    type: string;
    description: string;
    severity: number;
}
