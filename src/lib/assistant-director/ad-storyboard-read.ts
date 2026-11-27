/* Assistant Director — `readStoryboard` (storyboard-doors-1, owner GO 2026-11-25): the tool. The board read itself
   (pure, tested) is ad-storyboard-board.ts — loaded only when the tool runs, so the registry stays light. */

import type { ADTool } from './ad-types';

export const readStoryboard: ADTool = {
    key: 'readStoryboard',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'storyboard',
    label: 'Read the Storyboard',
    description:
        'Read the Storyboard as the cards show it: every shot in board order — its label ("1A", the name to target it by), ' +
        'scene, words (first line), picture yes/no, its takes (Take A, B… with the model when recorded, * = the CURRENT ' +
        'take), approved (locked), plus the frame shape (the format menu), the Safe lines setting and the picture model, plus each scene\'s header notes (numbered, which have a picture) ' +
        'and colour tag. Use it BEFORE saying which shots have / need a picture, what a scene\'s notes say, how many takes a shot has or which take is current. Long projects come per scene: ' +
        'pass scene (a number) to read one scene in full. Free, changes nothing.',
    classification: 'reversible',
    params: [{ id: 'scene', type: 'string', required: false, description: 'One scene only: its number ("2") or id. Omit = the whole board.' }],
    run: async (args) => {
        const [{ useProjectStore }, { useOutputAspect }] = await Promise.all([import('@/stores/project-store'), import('@/stores/output-aspect-store')]);
        const p = useProjectStore.getState().project;
        if (!p) return { ok: false, message: 'No project is open, so there is no Storyboard to read.' };
        let model: string;
        try {
            const { resolveImageEngine } = await import('@/components/vpb/ImageEngineSelect');
            model = resolveImageEngine('text-to-image')?.modelName ?? 'none picked';
        } catch (e) {
            model = `could not be read (${e instanceof Error ? e.message : String(e)})`;
        }
        const { storyboardReadout } = await import('./ad-storyboard-board');
        return storyboardReadout(p, { aspect: useOutputAspect.getState().aspect, model }, args.scene as string | undefined);
    },
};
