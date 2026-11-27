import { describe, it, expect } from 'vitest';
import { proposeCoverage, setupLabel, resolveCineStyle, type CineShotIn } from '@/lib/cinematographer';

// NOUS Sc.1 as written (shot list 1A–1I), all currently Close-up · eye-level · 50mm except the first two
const sc1: CineShotIn[] = [
    { id: '1A', text: 'Establish INT. CRT IMAGE - DAY', shotFraming: 'WS' },
    { id: '1B', text: 'The familiar @NOUS image: blue and white, flat, graphic, almost completely still. The camera is already moving slowly backward.', shotFraming: 'WS', characterCount: 1 },
    { id: '1C', text: 'Her hair shifts slightly.', shotFraming: 'CU', focalLength: '50mm', characterCount: 1 },
    { id: '1D', text: 'Her eyes move.', shotFraming: 'CU', focalLength: '50mm', characterCount: 1 },
    { id: '1E', text: 'As the camera continues its dolly back, the edges of an old CRT monitor begin to appear around the image.', shotFraming: 'CU' },
    { id: '1F', text: 'A blur crosses the two-dimensional frame.', shotFraming: 'CU', userSet: true },
    { id: '1G', text: 'We barely see him: a winged foot, the suggestion of a body moving too fast to register.', shotFraming: 'CU' },
    { id: '1H', text: '@HERMES runs through the image and kicks the Earth cleanly out of @NOUS\'s hand.', shotFraming: 'CU', characterCount: 2 },
    { id: '1I', text: 'The orb flies straight toward camera and punches through the CRT glass.', shotFraming: 'CU' },
];

describe('free cinematographer', () => {
    const p = proposeCoverage(sc1, 'French New Wave');
    const by = Object.fromEntries(p.shots.map((s) => [s.id, s]));

    it('reads the scene like a DP: master, tiny moments close, reveal wider, turn breaks, payoff hits the lens', () => {
        expect(setupLabel(by['1A'])).toBe('Wide · eye level · 24mm');
        expect(by['1B'].shotFraming).toBe('WS');                          // still, graphic image stays wide
        expect(by['1C'].shotFraming).toBe('ECU');                         // hair
        expect(by['1D'].shotFraming).toBe('ECU');                         // eyes
        expect(by['1D'].focalLength).not.toBe(by['1C'].focalLength);      // the cut reads
        expect(by['1E'].shotFraming).toBe('MS');                          // monitor appears → pull back
        expect(by['1G']).toMatchObject({ shotFraming: 'CU', cameraAngle: 'low' }); // insert on the foot
        expect(by['1H']).toMatchObject({ shotFraming: 'MS', cameraAngle: 'dutch', focalLength: '24mm' }); // the turn, both in frame
        expect(by['1I']).toMatchObject({ shotFraming: 'ECU', cameraAngle: 'low', focalLength: '14mm' });  // toward camera
    });

    it('proposes, never decides: hand-set shots are not ticked, unchanged shots are not ticked', () => {
        expect(by['1F'].yours).toBe(true);
        expect(by['1F'].ticked).toBe(false);
        expect(p.shots.filter((s) => s.ticked).every((s) => !s.same && !s.yours)).toBe(true);
        expect(p.mixBefore.CU).toBe(7);
        expect(p.mixAfter.CU + p.mixAfter.ECU).toBeLessThan(7);         // not all close anymore
    });

    it('never three identical sizes in a row', () => {
        const flat = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, text: 'She waits.' }));
        const f = proposeCoverage(flat, 'classical').shots.map((s) => s.shotFraming);
        for (let i = 2; i < f.length; i++) expect(f[i] === f[i - 1] && f[i - 1] === f[i - 2]).toBe(false);
    });

    it('the style changes the coverage', () => {
        const wkw = proposeCoverage(sc1, 'wong-kar-wai').shots;
        const ver = proposeCoverage(sc1, 'verite').shots;
        expect(wkw.find((s) => s.id === '1C')!.focalLength).toBe('135mm');
        expect(ver.find((s) => s.id === '1H')!.cameraAngle).toBe('eye-level');
        expect(resolveCineStyle('French New Wave')).toBe('french-new-wave');
        expect(resolveCineStyle('nonsense')).toBe('classical');
    });

    it('writes a one-sentence plan', () => {
        expect(p.plan).toMatch(/^open wide on 24mm/);
        expect(p.plan).toMatch(/dutch angle at the turn/);
        expect(p.style).toBe('French New Wave');
    });
});
