/* ─── Story Town — Cast Manifest Parser ─── */
/* Parses the ---CAST--- and ---LOCATIONS--- blocks appended by the LLM
   after screenplay generation. Maps directly to CharacterBible and
   LocationBible field names. */

export interface CastEntry {
    name: string;
    kind: string;          // raceOrSpecies
    gender: string;
    age: string;
    traits: string;        // personality
    profile: string;       // psychologicalProfile
    hair: string;
    distinguishing: string;
    clothing: string;
}

export interface LocationEntry {
    name: string;
    environment: string;   // interior / exterior / mixed
    time: string;          // timeOfDay
    weather: string;
    features: string;      // keyFeatures (comma-separated → array)
    extras: string;
}

export interface CastManifest {
    cast: CastEntry[];
    locations: LocationEntry[];
}

/**
 * Parse a field line like "Gender: Female" into [key, value].
 * Returns null if the line doesn't match the pattern.
 */
function parseField(line: string): [string, string] | null {
    const match = line.match(/^([A-Za-z]+):\s*(.+)$/);
    if (!match) return null;
    return [match[1].toLowerCase(), match[2].trim()];
}

/**
 * Split the raw LLM output into screenplay text and cast manifest.
 * If no ---CAST--- delimiter is found, returns the full text as screenplay
 * with empty cast/locations (graceful fallback).
 * Each section is parsed independently — a malformed cast block
 * will not prevent location parsing, and vice versa.
 */
export function splitScreenplayAndManifest(raw: string): {
    screenplay: string;
    manifest: CastManifest;
} {
    const castDelimiter = '---CAST---';
    const castIdx = raw.indexOf(castDelimiter);

    // No manifest found — graceful fallback
    if (castIdx === -1) {
        return {
            screenplay: raw.trim(),
            manifest: { cast: [], locations: [] },
        };
    }

    const screenplay = raw.substring(0, castIdx).trim();
    const manifestBlock = raw.substring(castIdx);

    const locDelimiter = '---LOCATIONS---';
    const locIdx = manifestBlock.indexOf(locDelimiter);

    const castBlock = locIdx === -1
        ? manifestBlock.substring(castDelimiter.length)
        : manifestBlock.substring(castDelimiter.length, locIdx);

    const locBlock = locIdx === -1
        ? ''
        : manifestBlock.substring(locIdx + locDelimiter.length);

    // Parse each block independently — one failure doesn't block the other
    let cast: CastEntry[] = [];
    let locations: LocationEntry[] = [];

    try {
        cast = parseCastBlock(castBlock);
    } catch (err) {
        console.warn('[Cast Manifest] Failed to parse cast block:', err);
    }

    try {
        locations = parseLocationBlock(locBlock);
    } catch (err) {
        console.warn('[Cast Manifest] Failed to parse location block:', err);
    }

    return { screenplay, manifest: { cast, locations } };
}

/**
 * Parse the cast block into CastEntry[].
 * Each character starts with a line that is ALL CAPS (or Title Case)
 * followed by labeled field lines.
 */
function parseCastBlock(block: string): CastEntry[] {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    const entries: CastEntry[] = [];
    let current: Partial<CastEntry> | null = null;

    for (const line of lines) {
        // Skip template/instruction lines the LLM might echo back
        if (line.startsWith('(') || line.startsWith('CHARACTER_NAME')) continue;
        if (line.startsWith('RULES') || line.startsWith('-') || line.startsWith('*')) continue;
        if (line.startsWith('Describe') || line.startsWith('Do NOT') || line.startsWith('Focus')) continue;

        const field = parseField(line);
        if (field) {
            if (!current) continue;
            const [key, value] = field;
            switch (key) {
                case 'kind': current.kind = value; break;
                case 'gender': current.gender = value; break;
                case 'age': current.age = value; break;
                case 'traits': current.traits = value; break;
                case 'profile': current.profile = value; break;
                case 'hair': current.hair = value; break;
                case 'distinguishing': current.distinguishing = value; break;
                case 'clothing': current.clothing = value; break;
            }
        } else {
            // This is a character name line — start a new entry
            if (current && current.name) {
                entries.push(fillCastDefaults(current));
            }
            current = { name: titleCase(line) };
        }
    }

    // Push the last entry
    if (current && current.name) {
        entries.push(fillCastDefaults(current));
    }

    return entries;
}

/**
 * Parse the location block into LocationEntry[].
 */
function parseLocationBlock(block: string): LocationEntry[] {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    const entries: LocationEntry[] = [];
    let current: Partial<LocationEntry> | null = null;

    for (const line of lines) {
        if (line.startsWith('(') || line.startsWith('LOCATION_NAME')) continue;
        if (line.startsWith('RULES') || line.startsWith('-') || line.startsWith('*')) continue;
        if (line.startsWith('Describe') || line.startsWith('Do NOT') || line.startsWith('Focus')) continue;

        const field = parseField(line);
        if (field) {
            if (!current) continue;
            const [key, value] = field;
            switch (key) {
                case 'environment': current.environment = value.toLowerCase(); break;
                case 'time': current.time = value; break;
                case 'weather': current.weather = value; break;
                case 'features': current.features = value; break;
                case 'extras': current.extras = value; break;
            }
        } else {
            if (current && current.name) {
                entries.push(fillLocationDefaults(current));
            }
            current = { name: line };
        }
    }

    if (current && current.name) {
        entries.push(fillLocationDefaults(current));
    }

    return entries;
}

function fillCastDefaults(partial: Partial<CastEntry>): CastEntry {
    return {
        name: partial.name || '',
        kind: partial.kind || 'Human',
        gender: partial.gender || 'Unspecified',
        age: partial.age || '',
        traits: partial.traits || '',
        profile: partial.profile || '',
        hair: partial.hair || '',
        distinguishing: partial.distinguishing || '',
        clothing: partial.clothing || '',
    };
}

function fillLocationDefaults(partial: Partial<LocationEntry>): LocationEntry {
    return {
        name: partial.name || '',
        environment: partial.environment || 'interior',
        time: partial.time || '',
        weather: partial.weather || '',
        features: partial.features || '',
        extras: partial.extras || '',
    };
}

function titleCase(name: string): string {
    // If already mixed case, keep it. Only transform ALL CAPS.
    if (name !== name.toUpperCase()) return name;
    return name
        .split(/\s+/)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
}
