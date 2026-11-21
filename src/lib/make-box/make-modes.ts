/* ═══════════════════════════════════════════════════════════════
   Make box — the MODES (owner 2026-11-12, phase 1: Picture · Video).
   ONE list. The AD's "+" drawer reads it (`drawerGroups` puts a "Make" group FIRST, before the auto-built tool
   groups), so the drawer can never drift from the modes, and there is never a second menu. No JSX here: the same
   list will feed the node back / properties panel (phase 4).
   ═══════════════════════════════════════════════════════════════ */
import type { ADMenuEntry, ADMenuGroup } from '@/lib/assistant-director/ad-tools';

export type MakeModeId = 'picture' | 'video';

/** Every setting chip the box knows, in the order they sit along the bottom. */
export type MakeSetting = 'engine' | 'quality' | 'resolution' | 'ratio' | 'length' | 'fps' | 'takes';
/** The chip titles (uppercase, shown at the top of each chip's list). */
export const SETTING_TITLE: Record<MakeSetting, string> = {
    engine: 'ENGINE', quality: 'QUALITY', resolution: 'RESOLUTION', ratio: 'RATIO', length: 'LENGTH', fps: 'FPS', takes: 'TAKES',
};

export interface MakeMode {
    id: MakeModeId;
    /** The mode chip's word ("Make · Picture"). */
    label: string;
    /** Drawer icon (the overlay's CapIcon names). */
    icon: string;
    /** The prompt's placeholder for this mode. */
    placeholder: string;
    /** The chips this mode can show (each still only when the picked engine has the choice). */
    settings: readonly MakeSetting[];
}

export const MAKE_MODES: readonly MakeMode[] = [
    { id: 'picture', label: 'Picture', icon: 'image', placeholder: 'Describe the picture — who, where, the light, the mood…',
        settings: ['engine', 'quality', 'ratio', 'takes'] },
    { id: 'video', label: 'Video', icon: 'film', placeholder: 'Describe what should happen in the shot…',
        settings: ['engine', 'quality', 'resolution', 'ratio', 'length', 'fps', 'takes'] },
];

export const makeMode = (id: MakeModeId): MakeMode => MAKE_MODES.find((m) => m.id === id)!;

/** A drawer entry: an AD tool entry, or a Make mode (action 'make'). */
export type DrawerEntry = Omit<ADMenuEntry, 'action'> & { action: ADMenuEntry['action'] | 'make'; mode?: MakeModeId };
export interface DrawerGroup { heading: string; items: DrawerEntry[] }

export const MAKE_GROUP = 'Make';

/** The AD tools whose old drawer rows ("Make an image" / "Make a video") the Make modes replace (owner 2026-11-13:
 *  the modes are the ONE way in). The tools themselves stay — the AD still calls them from chat. */
export const REPLACED_BY_MAKE: ReadonlySet<string> = new Set(['generateImage', 'generateVideo']);

/** The "+" drawer: the Make modes FIRST, then the AD's own tool groups (minus the replaced rows; the file entry keeps working). */
export function drawerGroups(toolGroups: readonly ADMenuGroup[]): DrawerGroup[] {
    const make: DrawerGroup = {
        heading: MAKE_GROUP,
        items: MAKE_MODES.map((m) => ({ toolKey: `make:${m.id}`, label: `Make · ${m.label}`, icon: m.icon, action: 'make' as const, mode: m.id })),
    };
    const rest = toolGroups.map((g) => ({ ...g, items: g.items.filter((i) => !REPLACED_BY_MAKE.has(i.toolKey)) })).filter((g) => g.items.length > 0);
    return [make, ...rest];
}

/** Takes the box offers (N runs of the same function, one after another). */
export const TAKE_COUNTS = [1, 2, 3, 4] as const;
