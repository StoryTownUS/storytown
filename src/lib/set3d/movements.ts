/* ═══════════════════════════════════════════════════════════════
   previs-1-movements (owner GO 2026-11-29) — THE movement catalogue. PURE data, no three.js.
   Every clip of every motion library we ship, in plain words, so a person in a shot gets ONE Action and a later job
   (Directing Engine / AD) can match a screenplay action line to it (matchMovement — word match, no AI).
   Libraries are a LIST: today the free Quaternius "Universal Animation Library" Standard (CC0,
   https://quaternius.com/packs/universalanimationlibrary.html — file + licence in public/motion/). The full set / CMU
   mocap are added later as another MOTION_LIBRARIES row + their clips here; nothing else changes.
   A_TPose is the rig's rest pose, not a movement (left out on purpose).
   ═══════════════════════════════════════════════════════════════ */

export interface MotionLibrary {
    /** Prefix of every movement id from this library ('ual:Walk_Loop'). */
    id: string;
    name: string;
    /** The rigged mannequin + its clips (glTF binary), served from public/. Loaded on demand (the 3D room only). */
    url: string;
    by: string;
    licence: string;
    link: string;
}

export const MOTION_LIBRARIES: readonly MotionLibrary[] = [
    {
        id: 'ual',
        name: 'Universal Animation Library (Standard)',
        url: '/motion/quaternius-ual-standard.glb',
        by: 'Quaternius',
        licence: 'CC0 1.0',
        link: 'https://quaternius.com/packs/universalanimationlibrary.html',
    },
];

export type MovementGroup = 'stand' | 'walk' | 'run' | 'sit' | 'crouch' | 'work' | 'fight' | 'weapon' | 'water' | 'drive' | 'dance' | 'fall' | 'other';

/** The Action pick shows the groups in this order, with these headings. */
export const MOVEMENT_GROUPS: readonly { id: MovementGroup; label: string }[] = [
    { id: 'stand', label: 'Stand' }, { id: 'walk', label: 'Walk' }, { id: 'run', label: 'Run' }, { id: 'sit', label: 'Sit' },
    { id: 'crouch', label: 'Crouch' }, { id: 'work', label: 'Work' }, { id: 'fight', label: 'Fight' }, { id: 'weapon', label: 'Weapon' },
    { id: 'water', label: 'Water' }, { id: 'drive', label: 'Drive' }, { id: 'dance', label: 'Dance' }, { id: 'fall', label: 'Fall' },
    { id: 'other', label: 'Other' },
];

export interface Movement {
    /** Stable: `<library id>:<clip name>`. Saved on the shot — never renamed. */
    id: string;
    name: string;
    group: MovementGroup;
    /** true = plays round and round; false = plays once and holds its last frame (Sit down, Stand up, a shot fired). */
    loops: boolean;
    clip: string;
    library: string;
    /** What a screenplay says for it ("sits", "takes a seat") — lower case, whole words or short phrases. */
    words: readonly string[];
}

const ual = (clip: string, name: string, group: MovementGroup, loops: boolean, words: string[]): Movement =>
    ({ id: `ual:${clip}`, name, group, loops, clip, library: 'ual', words });

/** Every clip of every library (catalogue order = the order a tie in matchMovement is broken by: common first). */
export const MOVEMENTS: readonly Movement[] = [
    ual('Idle_Loop', 'Stand (idle)', 'stand', true, ['stands', 'stand', 'standing', 'waits', 'waiting', 'wait', 'stays', 'watches', 'looks', 'listens', 'stands still']),
    ual('Idle_Talking_Loop', 'Stand, talking', 'stand', true, ['talks', 'talk', 'talking', 'says', 'speaks', 'tells', 'explains', 'argues', 'chats', 'asks', 'answers', 'shouts']),
    ual('Idle_Torch_Loop', 'Stand, holding a torch', 'stand', true, ['torch', 'holds a torch', 'flashlight', 'lantern', 'holds up a lamp']),
    ual('Walk_Loop', 'Walk', 'walk', true, ['walks', 'walk', 'walking', 'crosses', 'goes', 'heads', 'steps', 'moves', 'enters', 'exits', 'leaves', 'strolls', 'wanders', 'approaches', 'comes in']),
    ual('Walk_Formal_Loop', 'Walk — formal', 'walk', true, ['marches', 'struts', 'paces', 'strides', 'walks formally', 'parades']),
    ual('Jog_Fwd_Loop', 'Jog', 'run', true, ['jogs', 'jog', 'jogging', 'hurries', 'trots', 'rushes']),
    ual('Sprint_Loop', 'Sprint', 'run', true, ['runs', 'run', 'running', 'sprints', 'races', 'dashes', 'flees', 'chases', 'bolts']),
    ual('Sitting_Idle_Loop', 'Sitting', 'sit', true, ['sits', 'sit', 'sitting', 'seated', 'sat']),
    ual('Sitting_Talking_Loop', 'Sitting, talking', 'sit', true, ['sits and talks', 'sitting and talking', 'talks seated', 'sits talking']),
    ual('Sitting_Enter', 'Sit down', 'sit', false, ['sits down', 'sit down', 'takes a seat', 'take a seat', 'slumps into', 'drops into a chair']),
    ual('Sitting_Exit', 'Stand up', 'sit', false, ['stands up', 'stand up', 'gets up', 'get up', 'rises', 'gets to his feet', 'gets to her feet', 'gets to their feet']),
    ual('Crouch_Idle_Loop', 'Crouch', 'crouch', true, ['crouches', 'crouch', 'crouching', 'squats', 'ducks', 'hides', 'kneels']),
    ual('Crouch_Fwd_Loop', 'Sneak (crouched walk)', 'crouch', true, ['sneaks', 'sneak', 'creeps', 'tiptoes', 'prowls', 'crawls']),
    ual('PickUp_Table', 'Pick up (from a table)', 'work', false, ['picks up', 'pick up', 'grabs', 'takes', 'lifts', 'reaches for', 'snatches']),
    ual('Interact', 'Reach / use (press, open)', 'work', false, ['presses', 'opens', 'knocks', 'rings', 'touches', 'uses', 'turns the handle', 'pushes a button', 'switches']),
    ual('Push_Loop', 'Push', 'work', true, ['pushes', 'push', 'pushing', 'shoves']),
    ual('Fixing_Kneeling', 'Kneel and fix', 'work', true, ['fixes', 'repairs', 'kneels and', 'works on', 'tinkers', 'mends']),
    ual('Punch_Enter', 'Raise fists', 'fight', false, ['raises his fists', 'raises her fists', 'raises their fists', 'squares up', 'puts up his fists', 'fists up']),
    ual('Punch_Jab', 'Punch — jab', 'fight', false, ['punches', 'punch', 'jabs', 'hits']),
    ual('Punch_Cross', 'Punch — cross', 'fight', false, ['throws a punch', 'swings at', 'slugs', 'hooks', 'decks']),
    ual('Hit_Chest', 'Hit in the chest', 'fight', false, ['gets hit', 'is hit', 'takes a punch', 'reels', 'staggers']),
    ual('Hit_Head', 'Hit in the head', 'fight', false, ['hit in the head', 'head snaps back', 'punched in the face']),
    ual('Pistol_Idle_Loop', 'Hold a pistol', 'weapon', true, ['holds a gun', 'holds a pistol', 'gun in hand', 'pistol', 'gun', 'revolver']),
    ual('Pistol_Aim_Neutral', 'Draw / aim pistol', 'weapon', false, ['draws a gun', 'draws a pistol', 'draw pistols', 'draws pistols', 'draws', 'aims', 'points the gun', 'points a gun', 'levels the gun']),
    ual('Pistol_Aim_Up', 'Aim pistol up', 'weapon', false, ['aims up', 'points the gun up', 'fires into the air']),
    ual('Pistol_Aim_Down', 'Aim pistol down', 'weapon', false, ['aims down', 'points the gun down', 'aims at the floor']),
    ual('Pistol_Shoot', 'Shoot pistol', 'weapon', false, ['shoots', 'shoot', 'fires', 'opens fire', 'pulls the trigger']),
    ual('Pistol_Reload', 'Reload pistol', 'weapon', false, ['reloads', 'reload', 'loads the gun']),
    ual('Sword_Idle', 'Hold a sword', 'weapon', true, ['holds a sword', 'sword', 'blade', 'draws a sword', 'draws his sword', 'draws her sword']),
    ual('Sword_Attack', 'Sword attack', 'weapon', false, ['slashes', 'stabs', 'swings the sword', 'swings his sword', 'swings her sword', 'strikes']),
    ual('Sword_Attack_RM', 'Sword attack (moving forward)', 'weapon', false, ['lunges', 'thrusts']),
    ual('Swim_Fwd_Loop', 'Swim', 'water', true, ['swims', 'swim', 'swimming', 'paddles']),
    ual('Swim_Idle_Loop', 'Tread water', 'water', true, ['treads water', 'floats', 'in the water', 'bobs']),
    ual('Driving_Loop', 'Drive', 'drive', true, ['drives', 'drive', 'driving', 'steers', 'at the wheel', 'behind the wheel']),
    ual('Dance_Loop', 'Dance', 'dance', true, ['dances', 'dance', 'dancing', 'sways', 'grooves']),
    ual('Death01', 'Fall dead', 'fall', false, ['dies', 'falls dead', 'collapses', 'is shot', 'drops dead', 'keels over']),
    ual('Roll', 'Roll', 'fall', false, ['rolls', 'roll', 'tumbles', 'dives']),
    ual('Roll_RM', 'Roll (moving forward)', 'fall', false, ['rolls forward', 'somersaults', 'dives forward']),
    ual('Jump_Start', 'Jump (take off)', 'other', false, ['jumps', 'jump', 'leaps', 'hops', 'springs']),
    ual('Jump_Loop', 'In the air', 'other', true, ['in the air', 'mid-air', 'midair', 'falling through']),
    ual('Jump_Land', 'Land a jump', 'other', false, ['lands', 'land']),
    ual('Spell_Simple_Enter', 'Raise a hand (spell)', 'other', false, ['raises a hand', 'raises his hand', 'raises her hand', 'raises their hand']),
    ual('Spell_Simple_Idle_Loop', 'Hold a spell', 'other', true, ['magic', 'conjures', 'glows']),
    ual('Spell_Simple_Shoot', 'Cast a spell', 'other', false, ['casts', 'casts a spell', 'cast a spell', 'blasts']),
    ual('Spell_Simple_Exit', 'Lower the hand (spell)', 'other', false, ['lowers a hand', 'lowers his hand', 'lowers her hand', 'lowers their hand']),
];

/** The clips in a library file that are NOT movements (the rest pose). */
export const NOT_MOVEMENT_CLIPS: readonly string[] = ['A_TPose'];

export const STAND_MOVEMENT_ID = 'ual:Idle_Loop';
export const WALK_MOVEMENT_ID = 'ual:Walk_Loop';

const byId = new Map(MOVEMENTS.map((m) => [m.id, m]));
export const movementOf = (id: string | undefined | null): Movement | undefined => (id ? byId.get(id) : undefined);

/** A person's Action in a shot: the saved one, else the automatic default — has a walk path → Walk, else Stand (idle).
 *  An id no library knows any more falls back to the default too (never a broken pick). */
export function personMovement(saved: string | undefined | null, walks: boolean): Movement {
    return movementOf(saved) ?? byId.get(walks ? WALK_MOVEMENT_ID : STAND_MOVEMENT_ID)!;
}

const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9'\- ]+/g, ' ').split(/\s+/).filter(Boolean);

/** The best movement for an action line ("Deke sits at the counter" → Sitting), by plain word match — no AI.
 *  The longest matching phrase wins; a tie goes to the one earlier in the catalogue. null = nothing fits.
 *  ponytail: exact words only (no stemming) — add word forms to `words`, not cleverness here. */
export function matchMovement(text: string): Movement | null {
    const t = tokens(text);
    if (!t.length) return null;
    const hay = ` ${t.join(' ')} `;
    let best: Movement | null = null, bestLen = 0;
    for (const m of MOVEMENTS) {
        for (const w of m.words) {
            const n = tokens(w).length;
            if (n > bestLen && hay.includes(` ${tokens(w).join(' ')} `)) { best = m; bestLen = n; }
        }
    }
    return best;
}

/** A movement the user / AD named: its id, its plain name or its clip ("Walk — formal", "Sit down", "Walk_Formal_Loop"),
 *  else matchMovement over the words. null = nothing fits (ask plainly). */
export function findMovement(said: string): Movement | null {
    const k = said.trim().toLowerCase();
    if (!k) return null;
    return MOVEMENTS.find((m) => m.id.toLowerCase() === k || m.name.toLowerCase() === k || m.clip.toLowerCase() === k) ?? matchMovement(said);
}
