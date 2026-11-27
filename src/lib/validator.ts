/* ─── Storytelling Town — Validation Layer ─── */
/* Rules-based validator that checks generated output for compliance */

import { GeneratedConcept, NarrativeConfig, ValidationResult } from './types';

interface RuleResult {
    ruleId: string;
    ruleLabel: string;
    passed: boolean;
    detail: string;
}

/**
 * Check that all required facts appear verbatim in the script.
 */
function checkFactsVerbatim(concept: GeneratedConcept, config: NarrativeConfig): RuleResult {
    const missingFacts: string[] = [];
    const scriptLower = concept.script.toLowerCase();

    for (const fact of config.facts) {
        if (!scriptLower.includes(fact.toLowerCase())) {
            missingFacts.push(fact);
        }
    }

    return {
        ruleId: 'facts-verbatim',
        ruleLabel: 'Required Facts Included',
        passed: missingFacts.length === 0,
        detail: missingFacts.length === 0
            ? 'All required facts appear in the script.'
            : `Missing facts: ${missingFacts.map((f) => `"${f}"`).join(', ')}`,
    };
}

/**
 * Check that anti-keywords are not present in the script.
 */
function checkAntiKeywords(concept: GeneratedConcept, config: NarrativeConfig): RuleResult {
    const found: string[] = [];
    const scriptLower = concept.script.toLowerCase();

    for (const word of config.antiKeywords) {
        if (scriptLower.includes(word.toLowerCase())) {
            found.push(word);
        }
    }

    return {
        ruleId: 'anti-keywords',
        ruleLabel: 'Anti-Keywords Absent',
        passed: found.length === 0,
        detail: found.length === 0
            ? 'No prohibited keywords found.'
            : `Found prohibited keywords: ${found.join(', ')}`,
    };
}

/**
 * Check word count against generous narrative canvas.
 * Duration is editorial now — this validates creative richness, not brevity.
 * ~2.3 words/second speaking rate.
 */
function checkDuration(concept: GeneratedConcept, _config: NarrativeConfig): RuleResult {
    const NARRATIVE_CANVAS = 90; // seconds — generous creative canvas
    const wordCount = concept.script.split(/\s+/).filter(Boolean).length;
    const estimatedSeconds = wordCount / 2.3;
    // With a 90s canvas and generous tolerance, this should almost always pass
    const withinRange = estimatedSeconds <= NARRATIVE_CANVAS * 1.5 && estimatedSeconds >= 5;

    return {
        ruleId: 'duration',
        ruleLabel: 'Narrative Richness',
        passed: withinRange,
        detail: `${wordCount} words ≈ ${Math.round(estimatedSeconds)}s (canvas: ${NARRATIVE_CANVAS}s)`,
    };
}

/**
 * Check that a CTA is present.
 */
function checkCTA(concept: GeneratedConcept): RuleResult {
    const hasCTA = Boolean(concept.cta && concept.cta.trim().length > 0);

    return {
        ruleId: 'cta-present',
        ruleLabel: 'CTA Included',
        passed: hasCTA,
        detail: hasCTA ? 'Call to action is present.' : 'No call to action found.',
    };
}

/**
 * Check that shots are present and structured.
 */
function checkBeatStructure(concept: GeneratedConcept): RuleResult {
    const hasShots = concept.shots && concept.shots.length > 0;

    return {
        ruleId: 'beat-structure',
        ruleLabel: 'Shot Structure Valid',
        passed: hasShots,
        detail: hasShots
            ? `${concept.shots.length} shots in script.`
            : 'No shot structure found.',
    };
}

/**
 * Check that visual prompts are present for storyboard readiness.
 */
function checkVisualPrompts(concept: GeneratedConcept): RuleResult {
    const shotsWithVisuals = concept.shots?.filter(
        (s) => s.visualPrompt && s.visualPrompt.trim().length > 10
    ) || [];
    const totalShots = concept.shots?.length || 0;
    const allPresent = shotsWithVisuals.length === totalShots && totalShots > 0;

    return {
        ruleId: 'visual-prompts',
        ruleLabel: 'Visual Prompts Ready',
        passed: allPresent,
        detail: allPresent
            ? `All ${totalShots} shots have visual prompts for storyboard generation.`
            : `${shotsWithVisuals.length}/${totalShots} shots have visual prompts.`,
    };
}

/**
 * Check that numbers and dates from facts are preserved exactly.
 */
function checkNumbersPreserved(concept: GeneratedConcept, config: NarrativeConfig): RuleResult {
    // Extract numbers/dates from facts
    const numberPattern = /\b\d[\d\-\/\.\:\,]*\b/g;
    const factNumbers: string[] = [];

    for (const fact of config.facts) {
        const matches = fact.match(numberPattern);
        if (matches) factNumbers.push(...matches);
    }

    if (factNumbers.length === 0) {
        return {
            ruleId: 'numbers-preserved',
            ruleLabel: 'Numbers/Dates Preserved',
            passed: true,
            detail: 'No numbers or dates to verify.',
        };
    }

    const missing = factNumbers.filter((n) => !concept.script.includes(n));

    return {
        ruleId: 'numbers-preserved',
        ruleLabel: 'Numbers/Dates Preserved',
        passed: missing.length === 0,
        detail: missing.length === 0
            ? `All ${factNumbers.length} numbers/dates preserved correctly.`
            : `Missing: ${missing.join(', ')}`,
    };
}

/**
 * Run all validation rules against a single concept.
 */
export function validateConcept(
    concept: GeneratedConcept,
    config: NarrativeConfig
): ValidationResult {
    const rules: RuleResult[] = [
        checkFactsVerbatim(concept, config),
        checkAntiKeywords(concept, config),
        checkDuration(concept, config),
        checkCTA(concept),
        checkBeatStructure(concept),
        checkVisualPrompts(concept),
        checkNumbersPreserved(concept, config),
    ];

    return {
        conceptId: concept.id,
        passed: rules.every((r) => r.passed),
        rules,
    };
}

/**
 * Validate all concepts in a generation output.
 */
export function validateAllConcepts(
    concepts: GeneratedConcept[],
    config: NarrativeConfig
): ValidationResult[] {
    return concepts.map((concept) => validateConcept(concept, config));
}
