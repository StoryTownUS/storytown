/* ═══════════════════════════════════════════════════════════════
   MiroFish Seed Serializer
   
   Converts project-store state into structured text that MiroFish
   can use as "seed material" for its swarm simulation.
   
   Two serialization modes:
     - Writers Room: screenplay + character bibles → agents evaluate story
     - Film Crew:    shot list + scene structure → agents review storyboard
   
   Output is optimized for MiroFish's GraphRAG entity extraction.
   ═══════════════════════════════════════════════════════════════ */

import type { Scene, ShotRow, BibleEntity } from '@/lib/schema';
import type { MiroFishMode, MiroFishSeedPayload } from './types';
import { getPersonasForMode } from './persona-configs';

// ─── Public API ──────────────────────────────────────────────

export interface SerializerInput {
    mode: MiroFishMode;
    scenes: Scene[];
    shotRows: ShotRow[];
    bibleEntities: BibleEntity[];
    screenplayText?: string;        // Full screenplay plaintext
    logline?: string;
    narrative?: string;
    storyWorld?: string;
    directingStyle?: string;
    platform?: string;              // landscape | vertical | square
    projectTitle?: string;
    rounds?: number;                // Default 5
}

/**
 * Build a MiroFishSeedPayload ready to POST to the MiroFish backend.
 */
export function serializeProjectForMiroFish(input: SerializerInput): MiroFishSeedPayload {
    const { mode, rounds = 5 } = input;

    const seedText = mode === 'writers-room'
        ? serializeForWritersRoom(input)
        : serializeForFilmCrew(input);

    const predictionPrompt = mode === 'writers-room'
        ? buildWritersRoomPrompt(input)
        : buildFilmCrewPrompt(input);

    return {
        mode,
        seedText,
        personas: getPersonasForMode(mode),
        rounds,
        predictionPrompt,
    };
}

// ─── Writers Room Serializer ─────────────────────────────────

function serializeForWritersRoom(input: SerializerInput): string {
    const sections: string[] = [];

    // ── Project Header ──
    sections.push(`# PROJECT: ${input.projectTitle || 'Untitled'}`);
    if (input.logline) sections.push(`## LOGLINE\n${input.logline}`);
    if (input.narrative) sections.push(`## NARRATIVE SUMMARY\n${input.narrative}`);
    if (input.storyWorld) sections.push(`## STORY WORLD\n${input.storyWorld}`);

    // ── Characters ──
    const characters = input.bibleEntities.filter(e => e.type === 'character');
    if (characters.length > 0) {
        sections.push('## CHARACTERS');
        for (const char of characters) {
            const lines = [`### ${char.name}`];
            if (char.description) lines.push(`Description: ${char.description}`);
            if (char.age) lines.push(`Age: ${char.age}`);
            if (char.gender) lines.push(`Gender: ${char.gender}`);
            if (char.physicalDescription) lines.push(`Appearance: ${char.physicalDescription}`);
            if (char.wardrobe) lines.push(`Wardrobe: ${char.wardrobe}`);
            if (char.psychologicalProfile) lines.push(`Psychology: ${char.psychologicalProfile}`);
            sections.push(lines.join('\n'));
        }
    }

    // ── Locations ──
    const locations = input.bibleEntities.filter(e => e.type === 'location');
    if (locations.length > 0) {
        sections.push('## LOCATIONS');
        for (const loc of locations) {
            const lines = [`### ${loc.name}`];
            if (loc.description) lines.push(`Description: ${loc.description}`);
            if (loc.architecturalStyle) lines.push(`Style: ${loc.architecturalStyle}`);
            if (loc.atmosphere) lines.push(`Atmosphere: ${loc.atmosphere}`);
            sections.push(lines.join('\n'));
        }
    }

    // ── Scene Structure ──
    if (input.scenes.length > 0) {
        sections.push('## SCENE STRUCTURE');
        for (const scene of sortByOrder(input.scenes)) {
            const charNames = scene.characterIds
                .map(id => characters.find(c => c.id === id)?.name)
                .filter(Boolean)
                .join(', ');
            const lines = [
                `### Scene ${scene.order + 1}: ${scene.heading}`,
            ];
            if (charNames) lines.push(`Characters present: ${charNames}`);
            if (scene.dramaticPurpose) lines.push(`Purpose: ${scene.dramaticPurpose}`);
            if (scene.emotionalTone) lines.push(`Tone: ${scene.emotionalTone}`);

            // Include shots as beat summaries
            const sceneShots = sortByOrder(
                input.shotRows.filter(s => s.sceneId === scene.id)
            );
            if (sceneShots.length > 0) {
                lines.push(`Beats:`);
                for (const shot of sceneShots) {
                    const beatLine = `  - ${shot.beatLabel || shot.action || 'Beat'}`;
                    lines.push(beatLine);
                }
            }

            sections.push(lines.join('\n'));
        }
    }

    // ── Full Screenplay Text ──
    if (input.screenplayText?.trim()) {
        sections.push(`## SCREENPLAY\n\`\`\`\n${input.screenplayText.trim()}\n\`\`\``);
    }

    return sections.join('\n\n---\n\n');
}

// ─── Film Crew Serializer ────────────────────────────────────

function serializeForFilmCrew(input: SerializerInput): string {
    const sections: string[] = [];
    const characters = input.bibleEntities.filter(e => e.type === 'character');
    const locations = input.bibleEntities.filter(e => e.type === 'location');

    // ── Project Header ──
    sections.push(`# STORYBOARD REVIEW: ${input.projectTitle || 'Untitled'}`);
    if (input.logline) sections.push(`## LOGLINE\n${input.logline}`);
    if (input.directingStyle) sections.push(`Directing Style: ${input.directingStyle}`);
    if (input.platform) sections.push(`Format: ${input.platform}`);

    // ── Character & Location Reference (brief) ──
    if (characters.length > 0) {
        sections.push('## KEY CHARACTERS');
        for (const char of characters) {
            sections.push(`- **${char.name}**: ${char.description || 'No description'}`);
        }
    }
    if (locations.length > 0) {
        sections.push('## KEY LOCATIONS');
        for (const loc of locations) {
            sections.push(`- **${loc.name}**: ${loc.description || 'No description'}`);
        }
    }

    // ── Detailed Shot List (Scene by Scene) ──
    sections.push('## SHOT LIST');
    for (const scene of sortByOrder(input.scenes)) {
        const sceneShots = sortByOrder(
            input.shotRows.filter(s => s.sceneId === scene.id)
        );
        if (sceneShots.length === 0) continue;

        const sceneSec: string[] = [`### Scene ${scene.order + 1}: ${scene.heading}`];
        if (scene.emotionalTone) sceneSec.push(`Emotional tone: ${scene.emotionalTone}`);

        for (const shot of sceneShots) {
            const charNames = shot.characterIds
                .map(id => characters.find(c => c.id === id)?.name)
                .filter(Boolean)
                .join(', ');

            const shotLines = [
                `**Shot ${shot.order + 1}** — ${shot.shotFraming || 'MCU'}`,
            ];
            if (shot.action) shotLines.push(`  Action: ${shot.action}`);
            if (shot.subjectDescription) shotLines.push(`  Subject: ${shot.subjectDescription}`);
            if (shot.setting) shotLines.push(`  Setting: ${shot.setting}`);
            if (shot.emotion) shotLines.push(`  Mood: ${shot.emotion}`);
            if (charNames) shotLines.push(`  Characters: ${charNames}`);
            if (shot.movement) shotLines.push(`  Camera movement: ${shot.movement}`);
            if (shot.durationSeconds) shotLines.push(`  Duration: ${shot.durationSeconds}s`);
            if (shot.grammarLock?.locked) {
                shotLines.push(`  Locked camera: ${JSON.stringify(shot.grammarLock)}`);
            }
            if (shot.notes) shotLines.push(`  Director's note: ${shot.notes}`);

            sceneSec.push(shotLines.join('\n'));
        }

        sections.push(sceneSec.join('\n'));
    }

    // ── Production Context ──
    const totalShots = input.shotRows.length;
    const totalDuration = input.shotRows.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
    const shotTypeBreakdown = countBy(input.shotRows, s => s.shotFraming || 'MCU');

    sections.push('## PRODUCTION STATISTICS');
    sections.push(`Total shots: ${totalShots}`);
    sections.push(`Total duration: ${totalDuration}s (${(totalDuration / 60).toFixed(1)} min)`);
    sections.push(`Framing breakdown: ${Object.entries(shotTypeBreakdown).map(([k, v]) => `${k}: ${v}`).join(', ')}`);

    return sections.join('\n\n---\n\n');
}

// ─── Prediction Prompts ──────────────────────────────────────

function buildWritersRoomPrompt(input: SerializerInput): string {
    return `You are reviewing the screenplay for "${input.projectTitle || 'this project'}".

Evaluate the following aspects and discuss with the other writers in the room:
1. STORY STRUCTURE: Does the story build properly? Is there a clear arc with setup, confrontation, and resolution?
2. DIALOGUE: Does each character have a distinct voice? Is dialogue natural or "on-the-nose"?
3. PLOT CONSISTENCY: Are there plot holes, timeline errors, or unmotivated character decisions?
4. GENRE EXECUTION: Does the story fulfill or intelligently subvert genre expectations?
5. CHARACTER DEPTH: Are character arcs psychologically motivated? Do emotional shifts feel earned?
6. AUDIENCE ENGAGEMENT: Where might the audience lose interest? What hooks them?

For each issue found, be specific: reference scene numbers, character names, and exact dialogue.
For each suggestion, explain WHY it improves the story, not just WHAT to change.
Discuss and debate with the other writers — disagreement is productive.`;
}

function buildFilmCrewPrompt(input: SerializerInput): string {
    return `You are reviewing the storyboard/shot list for "${input.projectTitle || 'this project'}".

Evaluate the following aspects and discuss with the rest of the crew:
1. VISUAL RHYTHM: Is there enough variety in shot types? Do MCUs and wides alternate for pacing?
2. COVERAGE: Does every scene have adequate coverage (establishing, master, close-ups)?
3. CONTINUITY: Check for raccord/matching issues — screen direction, prop placement, time of day.
4. EMOTIONAL SUPPORT: Does each shot serve the scene's emotional intent?
5. TRANSITIONS: Will the shots cut together smoothly? Are there missing transition shots?
6. SOUND DESIGN: What sonic opportunities exist? Where should silence, ambience, or music drive the moment?
7. ART DIRECTION: Is the visual world consistent? Do colors and environments serve the narrative?

For each issue found, reference specific scene and shot numbers.
For each suggestion, specify the exact change (e.g., "Insert a WIDE at shot 5, Scene 3").
Debate with the crew — the best shot lists come from collaborative disagreement.`;
}

// ─── Utilities ───────────────────────────────────────────────

function sortByOrder<T extends { order: number }>(items: T[]): T[] {
    return [...items].sort((a, b) => a.order - b.order);
}

function countBy<T>(items: T[], keyFn: (item: T) => string): Record<string, number> {
    const result: Record<string, number> = {};
    for (const item of items) {
        const key = keyFn(item);
        result[key] = (result[key] || 0) + 1;
    }
    return result;
}
