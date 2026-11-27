/* ─── Storytelling Town — 10 Narrative Templates (Mamet-Aware) ─── */

import {
    NarrativeTemplate,
    BeatDefinition,
    SliderValues,
    Duration,
} from './types';

// ─── Helper: create a beat with word budgets + optional dramatic intention ───
interface DramaticIntent {
    want?: string;
    obstacle?: string;
    failureMode?: string;
    turnType?: string;
}

function beat(
    id: string,
    label: string,
    type: BeatDefinition['type'],
    budgets: Record<Duration, number>,
    dramatic?: DramaticIntent
): BeatDefinition {
    return {
        id,
        label,
        type,
        wordBudget: budgets,
        ...dramatic,
    };
}

// ─── Words-per-second estimate by platform ───
// Average speaking rate: ~2.5 words/second for broadcast
// We use 2.3 for safety margin
const WPS = 2.3;

export function totalWordBudget(duration: Duration): number {
    return Math.floor(duration * WPS);
}

// ════════════════════════════════════════════════════════════
// TEMPLATE 1: Problem → Fix → Action
// ════════════════════════════════════════════════════════════
const problemFixAction: NarrativeTemplate = {
    id: 'problem-fix-action',
    name: 'Problem → Solution',
    description: 'Identify a problem, present the solution, and drive action.',
    beats: [
        beat('hook', 'Hook / Problem', 'hook', { 15: 8, 30: 15, 60: 30, 90: 40, 180: 60 }, {
            want: 'Make the audience feel the problem viscerally',
            obstacle: 'Audience skepticism or detachment',
            failureMode: 'If the problem feels abstract, the fix won\'t land — must make it personal and immediate',
            turnType: 'disruption',
        }),
        beat('context', 'Context / Facts', 'fact', { 15: 8, 30: 18, 60: 35, 90: 55, 180: 100 }, {
            want: 'Ground the problem in undeniable evidence',
            obstacle: 'Complexity threatens to lose the audience',
            failureMode: 'Facts alone don\'t move people — must connect data to a human face',
            turnType: 'revelation',
        }),
        beat('fix', 'The Fix', 'resolution', { 15: 8, 30: 18, 60: 35, 90: 50, 180: 90 }, {
            want: 'Transform the problem into a solvable challenge',
            obstacle: 'The fix sounds too easy or too hard',
            failureMode: 'If the audience doesn\'t believe the fix works, the CTA dies',
            turnType: 'reversal',
        }),
        beat('cta', 'Call to Action', 'cta', { 15: 6, 30: 12, 60: 25, 90: 35, 180: 60 }, {
            want: 'Convert empathy into concrete action',
            obstacle: 'Inertia — knowing vs doing gap',
            failureMode: 'A vague CTA is no CTA — must be specific, urgent, and achievable now',
            turnType: 'decision',
        }),
        beat('disclaimer', 'Disclaimer', 'disclaimer', { 15: 4, 30: 6, 60: 13, 90: 27, 180: 50 }),
    ],
    ctaSlot: 3,
    disclaimerSlot: 4,
    affinityScorer: (s: SliderValues) => {
        return (s.tension / 100) * 0.5 + (s.voice / 100) * 0.2 + 0.3;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 2: Checklist Countdown
// ════════════════════════════════════════════════════════════
const checklistCountdown: NarrativeTemplate = {
    id: 'checklist-countdown',
    name: 'Checklist Countdown',
    description: 'Numbered list of items the audience should know or do.',
    beats: [
        beat('intro', 'Intro / Hook', 'hook', { 15: 8, 30: 12, 60: 20, 90: 30, 180: 45 }, {
            want: 'Promise the audience specific, actionable knowledge',
            obstacle: 'Audience assumes they already know this',
            failureMode: 'If the hook doesn\'t create a knowledge gap, the list feels redundant',
            turnType: 'disruption',
        }),
        beat('item1', 'Item 1', 'item', { 15: 6, 30: 12, 60: 25, 90: 35, 180: 65 }, {
            want: 'Deliver the first insight — the one that earns trust',
            obstacle: 'Must surprise without confusing',
            failureMode: 'If item 1 is obvious, audience stops watching — lead with the unexpected',
            turnType: 'revelation',
        }),
        beat('item2', 'Item 2', 'item', { 15: 6, 30: 12, 60: 25, 90: 35, 180: 65 }, {
            want: 'Build momentum — each item must raise the stakes',
            obstacle: 'Risk of repetitive structure',
            failureMode: 'Same format twice feels like padding — must shift tactic or angle',
            turnType: 'revelation',
        }),
        beat('item3', 'Item 3', 'item', { 15: 0, 30: 12, 60: 25, 90: 35, 180: 65 }, {
            want: 'Land the most impactful point — save the best for last',
            obstacle: 'Audience attention is fading',
            failureMode: 'The final item must reframe everything before it — or the list is just information',
            turnType: 'reversal',
        }),
        beat('cta', 'Call to Action', 'cta', { 15: 6, 30: 10, 60: 20, 90: 30, 180: 50 }, {
            want: 'Turn knowledge into behavior',
            obstacle: 'Information doesn\'t automatically become action',
            failureMode: 'Must connect the list to one specific next step',
            turnType: 'decision',
        }),
        beat('disclaimer', 'Disclaimer', 'disclaimer', { 15: 4, 30: 6, 60: 13, 90: 27, 180: 50 }),
    ],
    ctaSlot: 4,
    disclaimerSlot: 5,
    affinityScorer: (s: SliderValues) => {
        return ((100 - s.poetics) / 100) * 0.4 + ((100 - s.texture) / 100) * 0.3 + ((100 - s.tension) / 100) * 0.3;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 3: Myth vs Fact
// ════════════════════════════════════════════════════════════
const mythVsFact: NarrativeTemplate = {
    id: 'myth-vs-fact',
    name: 'Myth vs Fact',
    description: 'Counter misconceptions with verified civic facts.',
    beats: [
        beat('intro', 'Setup', 'hook', { 15: 6, 30: 10, 60: 18, 90: 25, 180: 40 }, {
            want: 'Establish that a commonly held belief is wrong',
            obstacle: 'People are defensive about their beliefs',
            failureMode: 'Attacking beliefs head-on creates resistance — must seduce with curiosity first',
            turnType: 'disruption',
        }),
        beat('myth1', 'Myth 1', 'myth', { 15: 6, 30: 10, 60: 20, 90: 28, 180: 50 }, {
            want: 'Present the misconception so vividly the audience recognizes it in themselves',
            obstacle: 'The myth feels reasonable — that\'s why people believe it',
            failureMode: 'If the myth feels like a straw man, the correction loses credibility',
            turnType: 'disruption',
        }),
        beat('truth1', 'Fact 1', 'truth', { 15: 6, 30: 12, 60: 22, 90: 30, 180: 55 }, {
            want: 'Replace the myth with an undeniable truth',
            obstacle: 'The truth is less exciting than the myth',
            failureMode: 'Must make the truth feel like a revelation, not a correction',
            turnType: 'revelation',
        }),
        beat('myth2', 'Myth 2', 'myth', { 15: 0, 30: 10, 60: 20, 90: 28, 180: 50 }, {
            want: 'Reveal a deeper, more dangerous misconception',
            obstacle: 'Audience may think the first myth was the only one',
            failureMode: 'Second myth must feel like escalation, not repetition',
            turnType: 'disruption',
        }),
        beat('truth2', 'Fact 2', 'truth', { 15: 0, 30: 12, 60: 22, 90: 30, 180: 55 }, {
            want: 'Deliver the truth that reframes the entire issue',
            obstacle: 'Must overcome accumulated skepticism',
            failureMode: 'The second fact must land harder than the first — or the pattern stalls',
            turnType: 'revelation',
        }),
        beat('cta', 'Call to Action', 'cta', { 15: 6, 30: 10, 60: 20, 90: 30, 180: 50 }, {
            want: 'Channel the audience\'s updated understanding into action',
            obstacle: 'New knowledge needs a clear outlet',
            failureMode: 'Without a CTA, myth-busting becomes entertainment — not behavior change',
            turnType: 'decision',
        }),
        beat('disclaimer', 'Disclaimer', 'disclaimer', { 15: 4, 30: 6, 60: 13, 90: 27, 180: 50 }),
    ],
    ctaSlot: 5,
    disclaimerSlot: 6,
    affinityScorer: (s: SliderValues) => {
        return (s.voice / 100) * 0.4 + (s.texture / 100) * 0.4 + 0.2;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 4: FAQ Burst
// ════════════════════════════════════════════════════════════
const faqBurst: NarrativeTemplate = {
    id: 'faq-burst',
    name: 'FAQ Burst',
    description: 'Rapid Q&A format addressing common civic questions.',
    beats: [
        beat('intro', 'Intro', 'hook', { 15: 6, 30: 10, 60: 15, 90: 22, 180: 35 }, {
            want: 'Acknowledge the audience\'s confusion and promise clarity',
            obstacle: 'Multiple questions competing for attention',
            failureMode: 'Must prioritize questions by urgency — or the burst feels random',
            turnType: 'disruption',
        }),
        beat('q1', 'Question 1', 'question', { 15: 4, 30: 6, 60: 12, 90: 16, 180: 25 }, {
            want: 'Voice the most common question — the one everyone is thinking',
            obstacle: 'The question must feel authentic, not scripted',
            failureMode: 'If the question feels planted, the answers lose trust',
            turnType: 'disruption',
        }),
        beat('a1', 'Answer 1', 'answer', { 15: 6, 30: 12, 60: 22, 90: 30, 180: 50 }, {
            want: 'Deliver a clear, surprising answer that builds credibility',
            obstacle: 'Authoritative without being condescending',
            failureMode: 'A weak answer to the first question undermines everything after',
            turnType: 'revelation',
        }),
        beat('q2', 'Question 2', 'question', { 15: 0, 30: 6, 60: 12, 90: 16, 180: 25 }, {
            want: 'Deepen the inquiry — ask what the first answer didn\'t cover',
            obstacle: 'Must feel like natural follow-up, not filler',
            failureMode: 'If Q2 is unrelated to Q1, the sequence loses momentum',
            turnType: 'disruption',
        }),
        beat('a2', 'Answer 2', 'answer', { 15: 0, 30: 12, 60: 22, 90: 30, 180: 50 }, {
            want: 'Address the harder, more nuanced aspect',
            obstacle: 'Complexity threatens clarity',
            failureMode: 'Must simplify without lying — the tightrope of good explanation',
            turnType: 'revelation',
        }),
        beat('q3', 'Question 3', 'question', { 15: 0, 30: 0, 60: 12, 90: 16, 180: 25 }, {
            want: 'Ask the uncomfortable question everyone avoids',
            obstacle: 'May touch sensitive territory',
            failureMode: 'Dodging the hard question destroys all credibility built so far',
            turnType: 'disruption',
        }),
        beat('a3', 'Answer 3', 'answer', { 15: 0, 30: 0, 60: 22, 90: 30, 180: 50 }, {
            want: 'Answer honestly — even if the answer is imperfect',
            obstacle: 'Honesty can feel risky',
            failureMode: 'A PR non-answer here is worse than no answer — the audience will notice',
            turnType: 'revelation',
        }),
        beat('cta', 'Call to Action', 'cta', { 15: 6, 30: 10, 60: 18, 90: 28, 180: 45 }, {
            want: 'Direct the now-informed audience to the next resource',
            obstacle: 'Information overload can paralyze',
            failureMode: 'Must name ONE specific next step — not a menu of options',
            turnType: 'decision',
        }),
        beat('disclaimer', 'Disclaimer', 'disclaimer', { 15: 4, 30: 6, 60: 13, 90: 27, 180: 50 }),
    ],
    ctaSlot: 7,
    disclaimerSlot: 8,
    affinityScorer: (s: SliderValues) => {
        return ((100 - s.voice) / 100) * 0.3 + (s.texture / 100) * 0.3 + ((100 - s.tension) / 100) * 0.2 + 0.2;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 5: Mini Story with Turn
// ════════════════════════════════════════════════════════════
const miniStory: NarrativeTemplate = {
    id: 'mini-story',
    name: 'Story with a Twist',
    description: 'A short narrative arc with a dramatic turning point that changes everything.',
    beats: [
        beat('setup', 'Scene Setup', 'setup', { 15: 8, 30: 14, 60: 28, 90: 42, 180: 70 }, {
            want: 'The protagonist tries to hold onto their current world',
            obstacle: 'Something in the routine is already cracking',
            failureMode: 'The comfortable world becomes unsustainable — cracks demand attention',
            turnType: 'disruption',
        }),
        beat('tension', 'Rising Tension', 'rising', { 15: 6, 30: 14, 60: 28, 90: 40, 180: 70 }, {
            want: 'Attempt to solve the problem with the obvious approach',
            obstacle: 'The obvious solution doesn\'t work or makes things worse',
            failureMode: 'The old tactics fail — must try something new or face consequences',
            turnType: 'refusal',
        }),
        beat('turn', 'The Turn', 'turn', { 15: 6, 30: 14, 60: 28, 90: 38, 180: 70 }, {
            want: 'Force a decision that cannot be undone',
            obstacle: 'Both options have real costs',
            failureMode: 'The character chooses — and the choice reveals who they really are',
            turnType: 'reversal',
        }),
        beat('resolution', 'Resolution', 'resolution', { 15: 4, 30: 10, 60: 22, 90: 35, 180: 65 }, {
            want: 'Show the new world that the choice created',
            obstacle: 'Resolution must feel earned, not given',
            failureMode: 'If resolution is too easy, the turn meant nothing',
            turnType: 'revelation',
        }),
        beat('cta', 'Call to Action', 'cta', { 15: 6, 30: 10, 60: 20, 90: 28, 180: 50 }, {
            want: 'Connect the character\'s transformation to the audience\'s opportunity',
            obstacle: 'The story must land before the ask arrives',
            failureMode: 'A CTA that doesn\'t flow from the story feels like an ad break',
            turnType: 'decision',
        }),
        beat('disclaimer', 'Disclaimer', 'disclaimer', { 15: 4, 30: 6, 60: 13, 90: 27, 180: 50 }),
    ],
    ctaSlot: 4,
    disclaimerSlot: 5,
    affinityScorer: (s: SliderValues) => {
        return (s.poetics / 100) * 0.3 + ((100 - s.voice) / 100) * 0.3 + (s.tension / 100) * 0.2 + 0.2;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 6: Urgency Bulletin
// ════════════════════════════════════════════════════════════
const urgencyBulletin: NarrativeTemplate = {
    id: 'urgency-bulletin',
    name: 'Breaking Alert',
    description: 'High-urgency alert with immediate action required.',
    beats: [
        beat('alert', 'Alert / Hook', 'hook', { 15: 8, 30: 15, 60: 28, 90: 38, 180: 55 }, {
            want: 'Stop everything and command attention — this matters NOW',
            obstacle: 'Information fatigue and alert numbness',
            failureMode: 'If the alert doesn\'t feel different from normal messaging, it gets ignored',
            turnType: 'disruption',
        }),
        beat('facts', 'Critical Facts', 'fact', { 15: 8, 30: 18, 60: 35, 90: 55, 180: 100 }, {
            want: 'Deliver exactly the information needed for survival or compliance',
            obstacle: 'Must be precise without creating panic',
            failureMode: 'Too much detail overwhelms — too little endangers. Hit the vital few.',
            turnType: 'revelation',
        }),
        beat('action', 'Immediate Action', 'cta', { 15: 8, 30: 15, 60: 30, 90: 45, 180: 80 }, {
            want: 'Tell people exactly what to do RIGHT NOW — step by step',
            obstacle: 'Fear can paralyze instead of mobilize',
            failureMode: 'Vague instructions kill people — be militarily specific',
            turnType: 'decision',
        }),
        beat('resources', 'Resources / Help', 'resolution', { 15: 4, 30: 10, 60: 22, 90: 35, 180: 65 }, {
            want: 'Provide lifelines for those who need more help',
            obstacle: 'Must not dilute the urgency of the main action',
            failureMode: 'Resources without context feel like fine print — must connect to the human need',
            turnType: 'revelation',
        }),
        beat('disclaimer', 'Disclaimer', 'disclaimer', { 15: 4, 30: 6, 60: 13, 90: 27, 180: 50 }),
    ],
    ctaSlot: 2,
    disclaimerSlot: 4,
    affinityScorer: (s: SliderValues) => {
        return (s.tension / 100) * 0.4 + (s.voice / 100) * 0.3 + ((100 - s.poetics) / 100) * 0.3;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 7: Classic Three Acts
// ════════════════════════════════════════════════════════════
const classicThreeActs: NarrativeTemplate = {
    id: 'classic-three-acts',
    name: 'Classic Three Acts',
    description: 'The timeless dramatic structure: setup the world, confront the conflict, resolve the story.',
    beats: [
        beat('setup', 'Setup — World & Character', 'setup', { 15: 10, 30: 18, 60: 35, 90: 50, 180: 85 }, {
            want: 'Establish what the protagonist values most — the thing they cannot lose',
            obstacle: 'The ordinary world constrains them in ways they don\'t yet see',
            failureMode: 'The status quo has cracks — something is already unsustainable',
            turnType: 'disruption',
        }),
        beat('inciting', 'Inciting Incident', 'hook', { 15: 6, 30: 12, 60: 22, 90: 32, 180: 55 }, {
            want: 'Preserve the normal world — resist the disruption',
            obstacle: 'An external force destroys stability and demands response',
            failureMode: 'Ignoring the disruption becomes impossible — the protagonist must act',
            turnType: 'disruption',
        }),
        beat('rising', 'Rising Action', 'rising', { 15: 6, 30: 12, 60: 25, 90: 38, 180: 70 }, {
            want: 'Solve the problem using familiar tools and old tactics',
            obstacle: 'Each attempt reveals the problem is bigger than expected',
            failureMode: 'Old methods fail — must escalate commitment or change approach entirely',
            turnType: 'refusal',
        }),
        beat('midpoint', 'Midpoint Turn', 'turn', { 15: 0, 30: 10, 60: 20, 90: 30, 180: 55 }, {
            want: 'Achieve what they thought they wanted — or lose everything trying',
            obstacle: 'Success reveals the real problem was something else entirely',
            failureMode: 'What they won isn\'t what they needed — the story pivots on this realization',
            turnType: 'reversal',
        }),
        beat('climax', 'Climax', 'resolution', { 15: 6, 30: 10, 60: 22, 90: 35, 180: 65 }, {
            want: 'Face the real challenge with new understanding and higher stakes',
            obstacle: 'Must sacrifice something valuable to get what truly matters',
            failureMode: 'The cost of the climax must be visible — victory is never free',
            turnType: 'sacrifice',
        }),
        beat('resolution', 'Resolution', 'resolution', { 15: 4, 30: 8, 60: 14, 90: 22, 180: 40 }, {
            want: 'Show the transformed world — what changed because of the journey',
            obstacle: 'Resolution must feel earned, not bestowed',
            failureMode: 'The new normal must be visibly different from the opening — or nothing was learned',
            turnType: 'revelation',
        }),
    ],
    ctaSlot: -1,
    disclaimerSlot: -1,
    affinityScorer: (s: SliderValues) => {
        return (s.poetics / 100) * 0.35 + (s.texture / 100) * 0.3 + (1 - Math.abs(s.tension - 50) / 100) * 0.35;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 8: Journey & Transformation
// ════════════════════════════════════════════════════════════
const journeyTransformation: NarrativeTemplate = {
    id: 'journey-transformation',
    name: 'Journey & Transformation',
    description: 'Follow a character from their ordinary world through a challenge that transforms them.',
    beats: [
        beat('ordinary', 'Ordinary World', 'setup', { 15: 8, 30: 15, 60: 28, 90: 42, 180: 70 }, {
            want: 'Show the character settled into a life they tell themselves is enough',
            obstacle: 'Comfort masks a deeper unmet need',
            failureMode: 'The ordinary world reveals its limits — a void the character can\'t name yet',
            turnType: 'disruption',
        }),
        beat('call', 'The Challenge', 'hook', { 15: 6, 30: 12, 60: 24, 90: 35, 180: 60 }, {
            want: 'Refuse the call — the character tries to stay safe',
            obstacle: 'The challenge is genuinely frightening or costly',
            failureMode: 'Staying safe becomes more dangerous than facing the challenge',
            turnType: 'refusal',
        }),
        beat('trials', 'Trials & Struggle', 'rising', { 15: 6, 30: 14, 60: 28, 90: 42, 180: 75 }, {
            want: 'Survive each trial using existing skills and allies',
            obstacle: 'Each trial strips away a layer of the old self',
            failureMode: 'The old identity can\'t handle what\'s coming — must grow or break',
            turnType: 'reversal',
        }),
        beat('change', 'The Change', 'turn', { 15: 6, 30: 12, 60: 25, 90: 38, 180: 70 }, {
            want: 'Make the irreversible choice that defines who they become',
            obstacle: 'The choice costs something real — there\'s no going back',
            failureMode: 'The transformation is visible in what the character does differently now',
            turnType: 'sacrifice',
        }),
        beat('newworld', 'New World', 'resolution', { 15: 4, 30: 10, 60: 20, 90: 30, 180: 55 }, {
            want: 'Inhabit the new identity — prove the change was real',
            obstacle: 'The new world tests whether the transformation holds',
            failureMode: 'If the character reverts, the journey was tourism — must show permanent change',
            turnType: 'revelation',
        }),
    ],
    ctaSlot: -1,
    disclaimerSlot: -1,
    affinityScorer: (s: SliderValues) => {
        return ((100 - s.voice) / 100) * 0.35 + (s.poetics / 100) * 0.35 + (s.texture / 100) * 0.3;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 9: Montage / Mood Piece
// ════════════════════════════════════════════════════════════
const montageMood: NarrativeTemplate = {
    id: 'montage-mood',
    name: 'Montage / Mood Piece',
    description: 'A visual poem — no traditional narrative, just rhythm, imagery, and feeling. Music videos, brand vibes, visual essays.',
    beats: [
        beat('opening', 'Opening Image', 'setup', { 15: 8, 30: 14, 60: 25, 90: 35, 180: 55 }, {
            want: 'Establish the emotional frequency — make the audience feel before they think',
            obstacle: 'Must create an atmosphere in seconds without exposition',
            failureMode: 'If the opening image is generic, the mood never takes hold',
            turnType: 'revelation',
        }),
        beat('rhythm1', 'Rhythm Beat 1', 'body', { 15: 6, 30: 12, 60: 22, 90: 32, 180: 55 }, {
            want: 'Deepen the established frequency — add texture and detail',
            obstacle: 'Must vary visual rhythm without breaking the tonal thread',
            failureMode: 'Sameness kills montage — each beat must introduce a new visual element',
            turnType: 'revelation',
        }),
        beat('rhythm2', 'Rhythm Beat 2', 'body', { 15: 6, 30: 12, 60: 22, 90: 32, 180: 55 }, {
            want: 'Introduce contrast or counterpoint — complicate the mood',
            obstacle: 'Tonal shift must feel organic, not jarring',
            failureMode: 'Without contrast, the montage becomes wallpaper — must create dynamic tension',
            turnType: 'reversal',
        }),
        beat('peak', 'Emotional Peak', 'turn', { 15: 6, 30: 12, 60: 24, 90: 36, 180: 65 }, {
            want: 'Hit the audience at the emotional peak — the single image they\'ll remember',
            obstacle: 'Must feel inevitable, not forced',
            failureMode: 'The peak must be visually and emotionally distinct from everything before',
            turnType: 'revelation',
        }),
        beat('rhythm3', 'Rhythm Beat 3', 'body', { 15: 0, 30: 8, 60: 18, 90: 28, 180: 50 }, {
            want: 'Begin the exhale — let the peak resonate',
            obstacle: 'Must not collapse energy too quickly',
            failureMode: 'Post-peak beats must hold emotional weight without competing with the peak',
            turnType: 'decision',
        }),
        beat('closing', 'Closing Image', 'resolution', { 15: 6, 30: 10, 60: 18, 90: 25, 180: 45 }, {
            want: 'Bookend the piece — the closing must rhyme with the opening',
            obstacle: 'Must feel like conclusion, not just ending',
            failureMode: 'A weak closing image undermines the entire mood — must leave an afterimage',
            turnType: 'revelation',
        }),
    ],
    ctaSlot: -1,
    disclaimerSlot: -1,
    affinityScorer: (s: SliderValues) => {
        return (s.poetics / 100) * 0.4 + ((100 - s.tension) / 100) * 0.3 + ((100 - s.texture) / 100) * 0.3;
    },
};

// ════════════════════════════════════════════════════════════
// TEMPLATE 10: Real Voice
// ════════════════════════════════════════════════════════════
const realVoice: NarrativeTemplate = {
    id: 'real-voice',
    name: 'Real Voice',
    description: 'A real person shares their story. Authentic, intimate, built around a genuine moment of change.',
    beats: [
        beat('intro', 'Meet the Person', 'setup', { 15: 8, 30: 15, 60: 28, 90: 40, 180: 65 }, {
            want: 'Make the audience care about this specific person in seconds',
            obstacle: 'Strangers don\'t automatically earn empathy',
            failureMode: 'Must show, not tell, who this person is — one vivid detail beats a biography',
            turnType: 'revelation',
        }),
        beat('backstory', 'Their World', 'rising', { 15: 6, 30: 12, 60: 25, 90: 38, 180: 65 }, {
            want: 'Show what life looked like before the change',
            obstacle: 'Backstory must feel necessary, not indulgent',
            failureMode: 'Only include backstory that makes the coming change more powerful',
            turnType: 'disruption',
        }),
        beat('moment', 'The Moment', 'turn', { 15: 6, 30: 14, 60: 28, 90: 42, 180: 75 }, {
            want: 'Relive the single moment when everything shifted',
            obstacle: 'Must be a specific, concrete moment — not a gradual process',
            failureMode: 'If the moment is abstract ("I started to feel different"), it has no dramatic power',
            turnType: 'reversal',
        }),
        beat('change', 'What Changed', 'resolution', { 15: 6, 30: 12, 60: 24, 90: 35, 180: 65 }, {
            want: 'Show the tangible difference — what\'s different NOW because of that moment',
            obstacle: 'Must avoid cliché transformation language',
            failureMode: 'Change must be visible in behavior, not just stated — show the new routine',
            turnType: 'revelation',
        }),
        beat('takeaway', 'The Takeaway', 'resolution', { 15: 4, 30: 10, 60: 20, 90: 28, 180: 50 }, {
            want: 'Let the person speak directly to the audience — their message in their words',
            obstacle: 'Must not feel scripted or packaged',
            failureMode: 'The takeaway should feel like advice from a friend, not a brand message',
            turnType: 'decision',
        }),
    ],
    ctaSlot: -1,
    disclaimerSlot: -1,
    affinityScorer: (s: SliderValues) => {
        return ((100 - s.voice) / 100) * 0.35 + (s.texture / 100) * 0.35 + ((100 - s.tension) / 100) * 0.3;
    },
};

// ─── Export all templates ───
export const NARRATIVE_TEMPLATES: NarrativeTemplate[] = [
    // General-purpose storytelling
    classicThreeActs,
    journeyTransformation,
    miniStory,
    montageMood,
    realVoice,
    // Structured formats
    problemFixAction,
    checklistCountdown,
    mythVsFact,
    faqBurst,
    urgencyBulletin,
];

export function getTemplateById(id: string): NarrativeTemplate | undefined {
    return NARRATIVE_TEMPLATES.find((t) => t.id === id);
}
