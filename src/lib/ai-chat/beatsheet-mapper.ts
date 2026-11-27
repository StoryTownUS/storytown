/* ═══════════════════════════════════════════════════════════════
   Beatsheet Mapper — deterministic (HANDOFF §10b #1, #2, #4)

   Splits a recognized beat sheet into beat proposals. No LLM.
   Same input maps the same way twice. Never rewrites the user's
   text — every captured field is the document's own words.

   Field law (#2): Visual is the beat; Purpose / Audience Feeling /
   Voice Over ride along, never dropped.

   Loose-ends law (#4): anything that doesn't map (front matter,
   End Card, Creative Intent, unlabeled lines) lands in `leftovers`
   for the user to rule on — nothing is silently swallowed.
   ═══════════════════════════════════════════════════════════════ */

import { beatSheetLines } from './shape-classifier';

export interface MappedBeat {
    n: number;
    title: string;
    visual?: string;
    purpose?: string;
    feeling?: string;
    voiceOver?: string;
    /** Lines inside the beat that carried no label — kept, not guessed at. */
    unlabeled?: string;
}

export interface BeatsheetMap {
    workingTitle?: string;
    duration?: string;
    coreTheme?: string;
    beats: MappedBeat[];
    /** Everything that has no home yet — the loose-ends tray feed. */
    leftovers: Array<{ label: string; text: string }>;
}

const BEAT_HEAD = /^\s*BEAT\s+(\d+)\s*[—–-]\s*(.+?)\s*$/i;
const META = /^(Working Title|Duration|Core Theme)\s*:\s*(.*)$/i;
const SECTION = /^(Purpose|Visual|Audience Feeling|Voice Over)(?:\s*\(([^)]*)\))?\s*:?\s*$/i;
const BACK = /^(End Card|Creative Intent)\s*:?\s*$/i;

type SectionKey = 'purpose' | 'visual' | 'feeling' | 'voiceOver';

const SECTION_KEYS: Record<string, SectionKey> = {
    'purpose': 'purpose',
    'visual': 'visual',
    'audience feeling': 'feeling',
    'voice over': 'voiceOver',
};

export function mapBeatsheet(text: string): BeatsheetMap {
    const map: BeatsheetMap = { beats: [], leftovers: [] };

    let beat: MappedBeat | null = null;
    let section: SectionKey | null = null;
    let metaKey: 'workingTitle' | 'duration' | 'coreTheme' | null = null;
    let backBlock: { label: string; text: string } | null = null;

    const append = (obj: Record<string, string | undefined>, key: string, line: string) => {
        const prev = obj[key];
        if (!prev) { obj[key] = line; return; }
        // Reflow PDF wraps: a line that ends without sentence-ending
        // punctuation was wrapped by layout, not authored as a break —
        // its continuation joins with a space. Authored short lines
        // ("Thoughts overlap.") end with punctuation and keep their line.
        obj[key] = /[.!?…:"”’)]$/.test(prev.trimEnd())
            ? `${prev}\n${line}`
            : `${prev} ${line}`;
    };

    // The SAME normalized text the shape check counts (inline "BEAT 2 —", "Beat 2:", numbered beats).
    for (const raw of beatSheetLines(text).split('\n')) {
        // Strip bullet glyphs but keep the words exactly as written
        const line = raw.replace(/^[\s●•◦▪-]+(?=\S)/, '').trim();
        if (!line || /^[●•◦▪]+$/.test(raw.trim())) continue;

        const head = line.match(BEAT_HEAD);
        if (head) {
            if (beat) map.beats.push(beat);
            if (backBlock) { map.leftovers.push(backBlock); backBlock = null; }
            beat = { n: parseInt(head[1], 10), title: head[2] };
            section = null;
            metaKey = null;
            continue;
        }

        if (!beat) {
            // ── Front matter ──
            const meta = line.match(META);
            if (meta) {
                metaKey = meta[1].toLowerCase().startsWith('working') ? 'workingTitle'
                    : meta[1].toLowerCase().startsWith('duration') ? 'duration'
                    : 'coreTheme';
                if (meta[2].trim()) map[metaKey] = meta[2].trim();
                continue;
            }
            if (metaKey) {
                // Continuation of an open meta field (wrapped value)
                map[metaKey] = map[metaKey] ? `${map[metaKey]} ${line}` : line;
                continue;
            }
            map.leftovers.push({ label: 'Title line', text: line });
            continue;
        }

        // ── Back matter (after we've seen beats) ──
        const back = line.match(BACK);
        if (back) {
            if (backBlock) map.leftovers.push(backBlock);
            backBlock = { label: back[1], text: '' };
            section = null;
            continue;
        }
        if (backBlock) {
            backBlock.text = backBlock.text ? `${backBlock.text}\n${line}` : line;
            continue;
        }

        // ── Inside a beat ──
        const sec = line.match(SECTION);
        if (sec) {
            section = SECTION_KEYS[sec[1].toLowerCase()];
            // A speaker in parens ("Voice Over (Athena)") is authored
            // content — carry it, don't drop it.
            if (section === 'voiceOver' && sec[2]) {
                beat.voiceOver = `(${sec[2].trim()})`;
            }
            continue;
        }
        if (section) {
            append(beat as unknown as Record<string, string | undefined>, section, line);
        } else {
            append(beat as unknown as Record<string, string | undefined>, 'unlabeled', line);
        }
    }

    if (beat) map.beats.push(beat);
    if (backBlock) map.leftovers.push(backBlock);
    return map;
}
