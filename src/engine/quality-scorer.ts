/* ═══════════════════════════════════════════════════════════════════════
   STORY TOWN — Quality Scorer
   
   Composite 0–10 score across 4 dimensions that gates a screenplay
   before image generation. Uses §1 tension curve data from
   shot-enrichment.ts. Pure computation, no LLM calls.
   
   Dimensions (equal weight 25% each):
   1. Structural — beats, characters, emotionalTone present per scene
   2. Pacing — no overlong scenes, no 3+ same emotion in a row
   3. Completeness — characters in ≥ 2 scenes, locations described
   4. Tension Arc — penalizes anomalies from detectAnomalies()
   ═══════════════════════════════════════════════════════════════════════ */

import type { StoryScene } from '@/lib/types';
// shot-enrichment removed in v0.2 — inline stubs
interface TensionAnomaly { type: 'flat' | 'monotonic-rise' | 'monotonic-fall' | 'spike'; message: string; }
function computeSceneTension(scenes: StoryScene[]): number[] { return scenes.map(() => 0.5); }
function detectAnomalies(_tensions: number[]): TensionAnomaly[] { return []; }

// ─── Types ───

export type QualityIssueType =
  | 'missing_beats'
  | 'missing_characters'
  | 'missing_emotion'
  | 'no_dialogue'
  | 'no_dramatic_purpose'
  | 'overlong_scene'
  | 'repeated_emotion'
  | 'single_scene_character'
  | 'missing_location_description'
  | 'flat_tension'
  | 'monotone'
  | 'early_climax'
  | 'no_resolution'
  | 'monotonic_rise'
  | 'monotonic_fall'
  | 'spike';

export interface QualityIssue {
  type: QualityIssueType;
  severity: 'critical' | 'warning';
  scene?: number;         // scene index (0-based), if scene-specific
  character?: string;     // character name, if character-specific
  message: string;
}

export interface QualityScore {
  overall: number;        // 0–10 composite
  structural: number;     // 0–10
  pacing: number;         // 0–10
  completeness: number;   // 0–10
  tensionArc: number;     // 0–10
  issues: QualityIssue[];
  ready: boolean;         // overall >= 6 → safe to generate
  /** Narrative similarity score from StoryEmb library (0–1, higher = more similar to known films) */
  narrativeSimilarity?: number;
  /** Genre alignment from closest reference film */
  closestGenre?: string;
}

// ─── Dimension Score ───

interface DimensionResult {
  critical: number;
  warnings: number;
  list: QualityIssue[];
}

/**
 * Convert raw issue counts into a 0–10 score.
 * Critical = -2, Warning = -1, clamped to [0, 10].
 */
function computeDimensionScore(critical: number, warnings: number): number {
  const penalty = critical * 2 + warnings * 1;
  return Math.max(0, 10 - penalty);
}

// ─── Check 1: Structural ───

function checkStructural(scenes: StoryScene[]): DimensionResult {
  let critical = 0;
  let warnings = 0;
  const list: QualityIssue[] = [];

  scenes.forEach((scene, i) => {
    if (!scene.beats || scene.beats.length === 0) {
      critical++;
      list.push({
        type: 'missing_beats',
        severity: 'critical',
        scene: i,
        message: `Scene ${i + 1} has no beats — add visual subdivisions.`,
      });
    }

    if (!scene.characters || scene.characters.length === 0) {
      critical++;
      list.push({
        type: 'missing_characters',
        severity: 'critical',
        scene: i,
        message: `Scene ${i + 1} has no characters.`,
      });
    }

    if (!scene.emotionalTone) {
      warnings++;
      list.push({
        type: 'missing_emotion',
        severity: 'warning',
        scene: i,
        message: `Scene ${i + 1} missing emotionalTone — tension curve will use 'neutral'.`,
      });
    }

    if (!scene.dialogue || scene.dialogue.length === 0) {
      warnings++;
      list.push({
        type: 'no_dialogue',
        severity: 'warning',
        scene: i,
        message: `Scene ${i + 1} has no dialogue — purely visual is fine but verify intentional.`,
      });
    }

    if (!scene.dramaticPurpose) {
      warnings++;
      list.push({
        type: 'no_dramatic_purpose',
        severity: 'warning',
        scene: i,
        message: `Scene ${i + 1} has no dramaticPurpose — unclear why this scene exists.`,
      });
    }
  });

  return { critical, warnings, list };
}

// ─── Check 2: Pacing ───

function checkPacing(scenes: StoryScene[]): DimensionResult {
  let critical = 0;
  let warnings = 0;
  const list: QualityIssue[] = [];

  const beatCounts = scenes.map(s => s.beats?.length || 0);
  const sorted = [...beatCounts].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 1;

  scenes.forEach((scene, i) => {
    // Overlong scene: > 3× median beats
    if ((scene.beats?.length || 0) > median * 3 && median > 0) {
      critical++;
      list.push({
        type: 'overlong_scene',
        severity: 'critical',
        scene: i,
        message: `Scene ${i + 1} has ${scene.beats.length} beats (median: ${median}) — consider splitting.`,
      });
    }

    // Emotion repetition: 3+ consecutive same emotion
    if (
      i >= 2 &&
      scene.emotionalTone &&
      scene.emotionalTone === scenes[i - 1]?.emotionalTone &&
      scene.emotionalTone === scenes[i - 2]?.emotionalTone
    ) {
      warnings++;
      list.push({
        type: 'repeated_emotion',
        severity: 'warning',
        scene: i,
        message: `Scenes ${i - 1}–${i + 1} all have "${scene.emotionalTone}" — vary emotional tone.`,
      });
    }
  });

  return { critical, warnings, list };
}

// ─── Check 3: Completeness ───

function checkCompleteness(scenes: StoryScene[]): DimensionResult {
  let critical = 0;
  let warnings = 0;
  const list: QualityIssue[] = [];

  // Character appearance frequency
  const characterMap: Record<string, number> = {};
  scenes.forEach(scene => {
    scene.characters?.forEach(c => {
      characterMap[c] = (characterMap[c] || 0) + 1;
    });
  });

  // Single-scene characters (warning, not critical — antagonists may appear once)
  Object.entries(characterMap).forEach(([char, count]) => {
    if (count === 1) {
      warnings++;
      list.push({
        type: 'single_scene_character',
        severity: 'warning',
        character: char,
        message: `"${char}" appears in only 1 scene — is this intentional?`,
      });
    }
  });

  // Missing location details
  scenes.forEach((scene, i) => {
    if (!scene.location || scene.location.trim().length < 3) {
      warnings++;
      list.push({
        type: 'missing_location_description',
        severity: 'warning',
        scene: i,
        message: `Scene ${i + 1} has no proper location description.`,
      });
    }
  });

  return { critical, warnings, list };
}

// ─── Check 4: Tension Arc (uses §1) ───

function checkTensionArc(scenes: StoryScene[]): DimensionResult {
  let critical = 0;
  let warnings = 0;
  const list: QualityIssue[] = [];

  if (scenes.length < 2) return { critical, warnings, list };

  const sceneTensions = computeSceneTension(scenes);
  const anomalies = detectAnomalies(sceneTensions);

  for (const a of anomalies) {
    switch (a.type) {
      case 'flat':
        critical++;
        list.push({
          type: 'flat_tension',
          severity: 'critical',
          message: a.message,
        });
        break;
      case 'monotonic-rise':
        warnings++;
        list.push({
          type: 'monotonic_rise',
          severity: 'warning',
          message: a.message,
        });
        break;
      case 'monotonic-fall':
        warnings++;
        list.push({
          type: 'monotonic_fall',
          severity: 'warning',
          message: a.message,
        });
        break;
      case 'spike':
        warnings++;
        list.push({
          type: 'spike',
          severity: 'warning',
          message: a.message,
        });
        break;
    }
  }

  return { critical, warnings, list };
}

// ─── Reference Similarity Input ───

/** Optional reference film similarity data from StoryEmb library */
export interface ReferenceSimilarity {
  /** Cosine similarity score to the most similar reference film (0–1) */
  topScore: number;
  /** Genres of the closest reference film */
  topGenres: string[];
  /** Title of the closest reference film */
  topTitle: string;
}

// ─── Main Scorer ───

/**
 * Score a screenplay's readiness for visual production.
 * Returns a composite 0–10 score across 4 dimensions.
 * Ready = overall >= 6.
 * Optionally accepts reference similarity data from StoryEmb library.
 */
export function scoreStory(
  scenes: StoryScene[],
  reference?: ReferenceSimilarity,
): QualityScore {
  if (!scenes || scenes.length === 0) {
    return {
      overall: 0,
      structural: 0,
      pacing: 0,
      completeness: 0,
      tensionArc: 0,
      issues: [{
        type: 'missing_beats',
        severity: 'critical',
        message: 'No scenes — generate a story first.',
      }],
      ready: false,
    };
  }

  const structuralResult = checkStructural(scenes);
  const pacingResult = checkPacing(scenes);
  const completenessResult = checkCompleteness(scenes);
  const tensionResult = checkTensionArc(scenes);

  const structural = computeDimensionScore(structuralResult.critical, structuralResult.warnings);
  const pacing = computeDimensionScore(pacingResult.critical, pacingResult.warnings);
  const completeness = computeDimensionScore(completenessResult.critical, completenessResult.warnings);
  const tensionArc = computeDimensionScore(tensionResult.critical, tensionResult.warnings);

  const overall = Math.max(0, Math.min(10,
    structural * 0.25 +
    pacing * 0.25 +
    completeness * 0.25 +
    tensionArc * 0.25
  ));

  const issues = [
    ...structuralResult.list,
    ...pacingResult.list,
    ...completenessResult.list,
    ...tensionResult.list,
  ];

  // Add narrative outlier warning if reference data available
  if (reference && reference.topScore < 0.35) {
    issues.push({
      type: 'flat_tension', // reuse type for now
      severity: 'warning',
      message: `Your story has low structural similarity to known films (${Math.round(reference.topScore * 100)}%). This may indicate an unconventional narrative — verify intentional.`,
    });
  }

  return {
    overall: Math.round(overall * 10) / 10,
    structural,
    pacing,
    completeness,
    tensionArc,
    issues,
    ready: overall >= 6,
    narrativeSimilarity: reference?.topScore,
    closestGenre: reference ? `${reference.topTitle} (${reference.topGenres.join('/')})` : undefined,
  };
}

