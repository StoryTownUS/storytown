/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — the departments (areas)
   ───────────────────────────────────────────────────────────────
   Every AD tool names ONE department (`ADTool.area`) = the page where
   that tool's button lives. A department lists the pages it belongs to
   and ONE plain sentence the AD will read in the future "more tools"
   index (design ad-tool-structure-design-2026-11-04 §2).

   DATA ONLY today (AD-T1): nothing filters on it yet, the AD still sees
   every tool. A new department = one row here. A new tool = set `area`.
   `__tests__/ad-areas.test.ts` fails on a tool with no / unknown area,
   or a department with no description, no page or no tool.
   ═══════════════════════════════════════════════════════════════ */

import type { ADArea, ADPage } from './ad-types';

/** Every live page the AD can be on (use-ad-page-context.ts). */
export const AD_PAGES: readonly ADPage[] = ['welcome', 'develop', 'bible', 'coverage', 'storyboard', 'timeline', 'training'];

export const AD_AREAS: readonly ADArea[] = [
    {
        id: 'project',
        label: 'Project',
        description:
            'Move around the app, read what is in the project, plan a job, check the budget and prices, and see what the AD has done.',
        pages: AD_PAGES,
    },
    {
        id: 'write',
        label: 'Screenplay',
        description: 'Read, search and write the screenplay, bring a script in, and run Film Check on it.',
        pages: ['develop'],
    },
    {
        id: 'story',
        label: 'Story',
        description:
            'Build the story before the script: concepts, logline, summary, story world, beats and treatment, and turn them into scenes.',
        pages: ['develop'],
    },
    {
        id: 'bible',
        label: 'Story Bible',
        description:
            'The Story Bible: characters, locations and props, their pictures, the film look, background cast and 3D sets.',
        pages: ['bible'],
    },
    {
        id: 'coverage',
        label: 'Coverage',
        description:
            'Line the script into shots and block each scene on the floor plan: cameras, people, lights, room and film rules.',
        pages: ['coverage'],
    },
    {
        id: 'storyboard',
        label: 'Storyboard',
        description:
            'Make and fix the storyboard pictures: Prompt Composer, picture models, ingredients, takes, background crops and frame shape.',
        pages: ['storyboard'],
    },
    {
        id: 'muybridge',
        label: 'Muybridge',
        description:
            'The Muybridge canvas and timeline: make and change video shots, wire pictures, order and send shots, pick video engines.',
        pages: ['timeline'],
    },
    {
        id: 'sound',
        label: 'Sound',
        description: 'Make voice, sound effects and music, and move sound between the Muybridge timeline and canvas.',
        pages: ['timeline'],
    },
    {
        // KEY-G2: owner only (the server refuses everyone else). /observability resolves to 'welcome'.
        id: 'guests',
        label: 'Guest passes',
        description: "The owner's guest passes: give a guest more AI budget, or turn a guest on or off.",
        pages: ['welcome'],
    },
    {
        // Training Studio (/training, Pro, owner 2026-11-12): train actors and film looks on the director's own cloud GPU.
        id: 'training',
        label: 'Training Studio',
        description: 'The Training Studio: read who is being trained and the live run on the GPU, explain its settings, start or stop training.',
        pages: ['training'],
    },
    {
        // Cloud GPU (Stage 4, 2026-11-13): rent / read / extend / stop the director's own RunPod GPU (lib/cloud-gpu).
        id: 'cloudgpu',
        label: 'Cloud GPU',
        description: "Rent a cloud GPU on the director's own RunPod account, read how it is doing, give it more time, or stop it.",
        pages: ['timeline', 'training'],
    },
];

/** The department with this id, or undefined. */
export function getADArea(id: string): ADArea | undefined {
    return AD_AREAS.find((a) => a.id === id);
}
