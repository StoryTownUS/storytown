/* ═══════════════════════════════════════════════════════════════════════
   CONTINUITY RULES ENGINE

   Deterministic, rule-based continuity checks — no LLM calls.
   Tracks world state sequentially through scenes:
   - Character location tracking (teleport detection)
   - Prop introduction/reference tracking
   - Time-of-day consistency
   - Location transition logic (INT → EXT)

   Output: Issue[] in same format as continuity-agent.ts
   for seamless merging (agent handles interpretation, rules handle precision).
   ═══════════════════════════════════════════════════════════════════════ */

import type { StoryScene } from '@/lib/types';
import { TIME_GROUPS, INTERIOR_KEYWORDS, EXTERIOR_KEYWORDS } from '@/engine/locale-keywords';

/* ─── Types ─── */

export interface ContinuityIssue {
  type: 'character_teleport' | 'prop_unintroduced' | 'prop_forgotten' | 'time_jump' | 'location_logic';
  severity: 'critical' | 'warning' | 'info';
  sceneIndex: number;
  description: string;
  fix: string;
}

export interface ContinuityRuleReport {
  issues: ContinuityIssue[];
  worldState: WorldState;
}

/* ─── World State ─── */

interface WorldState {
  /** character name → last known location */
  characterLocations: Record<string, string>;
  /** prop name → scene index where first introduced */
  propIntroductions: Record<string, number>;
  /** props that have been referenced (used) beyond introduction */
  propsReferenced: Set<string>;
  /** current time of day group */
  timeGroup: string | null;
  /** current location */
  location: string | null;
}

/* ─── Time-of-Day Groups (imported from locale-keywords.ts) ─── */

function resolveTimeGroup(timeOfDay: string): string {
  const lower = timeOfDay.toLowerCase().trim();
  for (const [key, group] of Object.entries(TIME_GROUPS)) {
    if (lower.includes(key)) return group;
  }
  return 'UNKNOWN';
}

/* ─── Beat Types That Imply Travel ─── */

const TRAVEL_BEAT_TYPES = new Set([
  'arrival', 'departure', 'transition', 'travel',
]);

/**
 * Check if a scene has any beat that implies travel/transition.
 */
function hasTravelBeat(scene: StoryScene): boolean {
  return scene.beats?.some(b =>
    TRAVEL_BEAT_TYPES.has(b.classifiedBeatType || '')
  ) ?? false;
}

/* ─── Environment Type (INT/EXT) ─── */

function envType(location: string): 'INT' | 'EXT' | null {
  const lower = location.toLowerCase();
  // Prefix check (INT./EXT./INTERIOR/EXTERIOR)
  if (lower.startsWith('int')) return 'INT';
  if (lower.startsWith('ext')) return 'EXT';
  // Keyword substring match (centralized EN + ES keywords)
  if (INTERIOR_KEYWORDS.some(kw => lower.includes(kw))) return 'INT';
  if (EXTERIOR_KEYWORDS.some(kw => lower.includes(kw))) return 'EXT';
  return null;
}

/* ─── Core Engine ─── */

/**
 * Run deterministic continuity checks across all scenes.
 * Sequential world-state tracking.
 */
export function checkContinuity(scenes: StoryScene[]): ContinuityRuleReport {
  const issues: ContinuityIssue[] = [];

  const state: WorldState = {
    characterLocations: {},
    propIntroductions: {},
    propsReferenced: new Set(),
    timeGroup: null,
    location: null,
  };

  scenes.forEach((scene, i) => {
    // ─── 1. Character Location Tracking ───
    const currentLocation = scene.location || 'unknown';
    const sceneHasTravel = hasTravelBeat(scene);

    for (const char of (scene.characters || [])) {
      const prevLocation = state.characterLocations[char];

      if (prevLocation && prevLocation !== currentLocation && !sceneHasTravel) {
        // Check if the character was last seen somewhere else entirely
        // (allow if locations are in the same "area" — e.g., both "room" variants)
        const prevNorm = prevLocation.toLowerCase().replace(/[^a-z]/g, '');
        const currNorm = currentLocation.toLowerCase().replace(/[^a-z]/g, '');

        if (prevNorm !== currNorm) {
          issues.push({
            type: 'character_teleport',
            severity: 'warning',
            sceneIndex: i,
            description: `${char} was at "${prevLocation}" but appears at "${currentLocation}" without a travel beat.`,
            fix: `Add a transition or arrival beat before Scene ${i + 1}, or add a travel scene between these locations.`,
          });
        }
      }

      state.characterLocations[char] = currentLocation;
    }

    // ─── 2. Prop Tracking ───
    for (const prop of (scene.props || [])) {
      const propLower = prop.toLowerCase();

      if (!(propLower in state.propIntroductions)) {
        // First time seeing this prop
        state.propIntroductions[propLower] = i;
      } else {
        // Referenced again after introduction
        state.propsReferenced.add(propLower);
      }
    }

    // Check if beats reference props that were never introduced
    for (const beat of (scene.beats || [])) {
      for (const beatProp of (beat.props || [])) {
        const propLower = beatProp.toLowerCase();
        if (!(propLower in state.propIntroductions)) {
          issues.push({
            type: 'prop_unintroduced',
            severity: 'info',
            sceneIndex: i,
            description: `Beat references "${beatProp}" but it was never introduced in any scene's props list.`,
            fix: `Add "${beatProp}" to an earlier scene's props array, or add an establishing shot for it.`,
          });
          // Register it now to avoid duplicates
          state.propIntroductions[propLower] = i;
        }
      }
    }

    // ─── 3. Time-of-Day Consistency ───
    if (scene.timeOfDay) {
      const currentGroup = resolveTimeGroup(scene.timeOfDay);

      if (state.timeGroup && currentGroup !== 'UNKNOWN' && state.timeGroup !== 'UNKNOWN') {
        if (state.timeGroup !== currentGroup && !sceneHasTravel) {
          // Time jumped without transition
          issues.push({
            type: 'time_jump',
            severity: 'warning',
            sceneIndex: i,
            description: `Time jumps from "${state.timeGroup}" to "${currentGroup}" without a transition beat.`,
            fix: `Add a transition scene or time-lapse beat between Scene ${i} and Scene ${i + 1}.`,
          });
        }
      }

      if (currentGroup !== 'UNKNOWN') {
        state.timeGroup = currentGroup;
      }
    }

    // ─── 4. Location Logic (INT → EXT) ───
    if (state.location && scene.location) {
      const prevEnv = envType(state.location);
      const currEnv = envType(scene.location);

      if (prevEnv && currEnv && prevEnv !== currEnv && !sceneHasTravel) {
        issues.push({
          type: 'location_logic',
          severity: 'info',
          sceneIndex: i,
          description: `Scene moves from ${prevEnv} to ${currEnv} without a transition — "${state.location}" → "${scene.location}".`,
          fix: `Add a transition or establishing shot showing the character moving between locations.`,
        });
      }
    }

    state.location = scene.location || state.location;
  });

  // ─── Post-scan: Chekhov's Gun — props introduced but never used again ───
  for (const [prop, introScene] of Object.entries(state.propIntroductions)) {
    if (!state.propsReferenced.has(prop) && scenes.length > 3) {
      // Only flag if story is long enough for it to matter
      issues.push({
        type: 'prop_forgotten',
        severity: 'info',
        sceneIndex: introScene,
        description: `"${prop}" is introduced in Scene ${introScene + 1} but never referenced again.`,
        fix: `Either reference "${prop}" in a later scene or remove it to avoid Chekhov's Gun violation.`,
      });
    }
  }

  return { issues, worldState: state };
}

/**
 * Merge rule-based issues with LLM agent issues, deduplicating.
 * Rule issues take precedence (higher precision).
 */
export function mergeIssues(ruleIssues: ContinuityIssue[], llmIssues: ContinuityIssue[]): ContinuityIssue[] {
  const ruleSceneTypes = new Set(
    ruleIssues.map(i => `${i.sceneIndex}-${i.type}`)
  );

  // Keep all rule issues + LLM issues that don't overlap
  return [
    ...ruleIssues,
    ...llmIssues.filter(i => !ruleSceneTypes.has(`${i.sceneIndex}-${i.type}`)),
  ];
}
