/* V0.2 Stub — Critic Agent (removed in clean sweep) */

export interface CriticReport {
    overallScore: number;
    issues: CriticIssue[];
    suggestions: string[];
}

export interface CriticIssue {
    sceneIndex?: number;
    type: string;
    severity: 'critical' | 'warning' | 'info';
    message: string;
}
