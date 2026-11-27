/* ═══════════════════════════════════════════════════════════════
   ONE Storyboard: the Storyboard reads the shot list, the same way it did
   before the Coverage step was added (commit b9266609).

   The Coverage step had added a second layout inside the Storyboard: cards
   regrouped "by moment" with the script words beside each stack, a "Plays"
   toggle, a setup label ("1C Medium Close-Up") and a "Coverage: …" note on every
   card. The owner rejected it. This guard keeps that layout out:
   - the Storyboard renders each scene's shots straight from the shot list (no regrouping);
   - the shot card shows no Coverage label, note or Plays toggle;
   - the moment layout pieces are gone.
   Coverage still feeds the PICTURE prompt (use-vpb-generation); that is not a layout.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('ONE Storyboard: cards straight from the shot list', () => {
    it('the Storyboard renders each scene\'s shots in shot-list order, with no moment regrouping', () => {
        const vpb = read('components/VisualPromptBuilder.tsx');
        expect(vpb).not.toMatch(/BoardSceneCards|boardMoments|board-plays|pickPlaysOnBoard|sceneBoards/);
        expect(vpb).toMatch(/group\.shots\.map\(\(\{ shot, globalIndex: i \}\) =>/);
    });

    it('the shot card carries no Coverage setup label, Coverage note or Plays toggle', () => {
        const card = read('components/vpb/VpbShotCard.tsx');
        expect(card).not.toMatch(/PlaysToggle|coverageSetupLabel|coverageCardLine|setup-label|coverage-line|plays\?:/);
    });

    it('the moment-layout pieces are deleted', () => {
        expect(existsSync(join(root, 'components/coverage/BoardSceneCards.tsx'))).toBe(false);
        expect(existsSync(join(root, 'components/coverage/board-plays.ts'))).toBe(false);
        expect(read('lib/coverage/moment-rows.ts')).not.toMatch(/export function boardMoments/);
        expect(read('app/shot-cards.css')).not.toMatch(/vpb-moment-label|vpb-cover-note|vpb-plays-toggle|vpb-shot-card__setup-label/);
    });
});
