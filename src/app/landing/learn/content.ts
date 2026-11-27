// Learn guides — how-to pages with real screenshots. Adding a guide = add an entry here + its PNGs in public/learn/<id>/.
// English only, like faq/content.ts.
// "Train a LoRA" copied from docs/how-to/train-a-lora/README.md (recorded 2026-11-20 on the Orchestra LoRA).

export type GuideStep = { title: string; text: string; image?: string };
export type Callout = { kind: 'tip' | 'note'; text: string };
export type Guide = { id: string; topic: Topic; title: string; summary: string; intro: string; steps: GuideStep[]; tips: Callout[] };

// Sidebar order. Docs sidebar groups: all topics sit under "Using Story Town"; "Reference" holds plain links.
export const TOPICS = ['Write', 'Visualize', 'Muybridge', 'Story Bible', 'Training'] as const;
export type Topic = (typeof TOPICS)[number];
export const REFERENCE_LINKS = [{ title: 'What is Story Town', href: '/learn/what-is-story-town' }, { title: 'Credits', href: '/credits' }];

export const guides: Guide[] = [
    {
        id: 'train-a-lora',
        topic: 'Training',
        title: 'Train a LoRA',
        summary: 'Teach the video model a person, a look, or a way of moving from your own clips.',
        intro: 'A LoRA teaches the video model one thing from your own clips: a person, a look, or a way of moving.\n\nExample used here: **Orchestra** — a Motion LoRA where the music drives the movement.',
        steps: [
            { title: 'Open the Story Bible', text: 'Every LoRA belongs to a project, in the Story Bible.', image: '/learn/train-a-lora/01-story-bible.png' },
            { title: 'Story Bible → LoRAs', text: 'Click **LoRAs** at the bottom.', image: '/learn/train-a-lora/02-bible-loras.png' },
            { title: 'Pick what to train — "+ New LoRA"', text: 'Subject / Character, Style, Motion (Voice / Sound and Control coming next).', image: '/learn/train-a-lora/03-new-lora-kinds.png' },
            { title: 'The Training Studio', text: 'Left: add clips. Middle: your clips and their captions. Right: settings and the "Ready to train?" checklist.', image: '/learn/train-a-lora/04-studio-setup.png' },
            { title: 'Captions', text: 'Click **Caption all (AI)** — Lightricks’ own captioner writes a description of each clip. You check the first 3 next to their clip, then it captions the rest.\n\nRead each one against its clip in **Review mode**. Fix what’s wrong (camera moves are the most common miss: "static" when the camera actually zooms or pans), then **Approve**. Bad clip? **Leave out** (kept, not trained) or **Discard clip** (deleted).', image: '/learn/train-a-lora/07-review-mode.png' },
            { title: 'Settings', text: 'Every setting has a **?** that explains it in plain words. The defaults are Lightricks’ own recommended settings.', image: '/learn/train-a-lora/05-help-bubble.png' },
            { title: 'Advanced settings', text: '**Advanced** shows every number, with **Reset to recommended**.', image: '/learn/train-a-lora/06-advanced-settings.png' },
            { title: 'Ready to train → Train', text: 'The checklist turns green when: 20+ clips, all uploaded, captions approved, 3 test clips picked, a cloud GPU connected.\n\nTraining runs on your own cloud GPU (RunPod). The app shows the GPU and hours before anything is rented.' },
        ],
        tips: [
            { kind: 'tip', text: '**Good clips:** 4 s or longer, one single shot each (no camera cut inside), no TV logos or watermarks, nothing that isn’t the subject (e.g. no audience shots for an orchestra), with sound if the music should drive it.' },
        ],
    },
];


export const docHref = (g: Guide) => `/learn/docs/${g.id}`;

/** Topics that have at least one guide, in TOPICS order — empty topics are never shown. */
export function topicsWithGuides(list: Guide[] = guides) {
    return TOPICS.map(topic => ({ topic, guides: list.filter(g => g.topic === topic) })).filter(t => t.guides.length > 0);
}

/** Search box filter: every word must appear in the title, summary, topic, or any step's title/text. */
export function searchGuides(query: string, list: Guide[] = guides) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return list.filter(g => {
        const hay = [g.title, g.summary, g.topic, ...g.steps.flatMap(s => [s.title, s.text])].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
    });
}
