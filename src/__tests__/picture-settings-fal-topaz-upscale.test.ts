import { describe, it, expect } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal, strengthToPos, posToStrength } from '@/lib/picture-settings';
import { getProviderById } from '@/lib/studio-bridge/registry';

describe('fal-topaz-upscale — spec is registered with the maker\'s numbers', () => {
    const spec = PICTURE_SPECS['fal-topaz-upscale'];

    it('is registered and cites the maker\'s API page', () => {
        expect(spec).toBeDefined();
        expect(spec!.source).toBe('https://fal.ai/models/topaz/upscale/image/generative/llms.txt');
        expect(spec!.fields.map((f) => f.label)).toEqual([
            'Model',
            'Face enhancement', 'Face creativity', 'Face strength',
            'Enhancement strength', 'Wonder 3 & 3.5 only',
            'Subject detection', 'Wonder 3, Recovery, Recovery V2',
            'Creativity', 'Texture', 'Prompt', 'Autoprompt', 'Sharpen', 'Denoise', 'Redefine only',
            'Detail', 'Recovery V2 only',
            'Crop to fill',
        ]);
    });

    it('the Model choice carries all 9 Topaz models with maker default "Wonder 3"', () => {
        const model = spec!.fields.find((f) => f.key === 'model')!;
        if (model.kind !== 'choice') throw new Error('the model field must be a choice');
        expect(model.def).toBe('Wonder 3');
        expect(model.options.map((o) => o.value)).toEqual([
            'Wonder 3.5', 'Wonder 3', 'Wonder 2', 'Wonder', 'Recover 3', 'Standard MAX', 'Redefine', 'Recovery V2', 'Recovery',
        ]);
    });

    it('carries each new field with the maker\'s type, range and default', () => {
        const f = (key: string) => spec!.fields.find((x) => x.key === key)!;

        const faceEnhancement = f('faceEnhancement');
        if (faceEnhancement.kind !== 'onoff') throw new Error('face_enhancement must be a boolean (maker: boolean, default true)');
        expect(faceEnhancement.label).toBe('Face enhancement');
        expect(faceEnhancement.sendAs).toBe('face_enhancement');
        expect(faceEnhancement.def).toBe(true);

        const faceCreativity = f('faceCreativity');
        if (faceCreativity.kind !== 'slider') throw new Error('face_enhancement_creativity must be a float 0.0–1.0 (maker: float, range 0–1, default 0)');
        expect(faceCreativity.label).toBe('Face creativity');
        expect(faceCreativity.sendAs).toBe('face_enhancement_creativity');
        expect([faceCreativity.min, faceCreativity.max, faceCreativity.step, faceCreativity.def]).toEqual([0, 1, 0.05, 0]);

        const faceStrength = f('faceStrength');
        if (faceStrength.kind !== 'slider') throw new Error('face_enhancement_strength must be a float 0.0–1.0 (maker: float, range 0–1, default 0.8)');
        expect(faceStrength.label).toBe('Face strength');
        expect(faceStrength.sendAs).toBe('face_enhancement_strength');
        expect([faceStrength.min, faceStrength.max, faceStrength.step, faceStrength.def]).toEqual([0, 1, 0.05, 0.8]);

        const enhancementStrength = f('enhancementStrength');
        if (enhancementStrength.kind !== 'choice') throw new Error('enhancement_strength must be low|medium|high (maker: enum, no published default)');
        expect(enhancementStrength.label).toBe('Enhancement strength');
        expect(enhancementStrength.sendAs).toBe('enhancement_strength');
        expect(enhancementStrength.options.map((o) => o.value)).toEqual(['low', 'medium', 'high']);
        expect(enhancementStrength.def).toBe('medium'); // maker says "When omitted, Topaz auto-configures it" — ours is the middle

        const subjectDetection = f('subjectDetection');
        if (subjectDetection.kind !== 'choice') throw new Error('subject_detection must be All|Foreground|Background (maker: enum, default "All")');
        expect(subjectDetection.label).toBe('Subject detection');
        expect(subjectDetection.sendAs).toBe('subject_detection');
        expect(subjectDetection.options.map((o) => o.value)).toEqual(['All', 'Foreground', 'Background']);
        expect(subjectDetection.def).toBe('All');

        const texture = f('texture');
        if (texture.kind !== 'slider') throw new Error('texture must be an integer 1–5 (maker: integer, range 1–5, no published default)');
        expect(texture.label).toBe('Texture');
        expect(texture.sendAs).toBe('texture');
        expect([texture.min, texture.max, texture.step, texture.def]).toEqual([1, 5, 1, 3]); // ours: middle of the 1–5 range

        for (const key of ['sharpen', 'denoise', 'detail']) {
            const s = f(key);
            if (s.kind !== 'slider') throw new Error(`${key} must be a float 0.0–1.0 (maker: float, range 0–1, no published default)`);
            expect([s.min, s.max, s.step, s.def]).toEqual([0, 1, 0.05, 0.5]); // ours: middle of the 0–1 range
        }
        expect(f('sharpen').label).toBe('Sharpen');
        expect(f('sharpen').sendAs).toBe('sharpen');
        expect(f('denoise').label).toBe('Denoise');
        expect(f('denoise').sendAs).toBe('denoise');
        expect(f('detail').label).toBe('Detail');
        expect(f('detail').sendAs).toBe('detail');

        const cropToFill = f('cropToFill');
        if (cropToFill.kind !== 'onoff') throw new Error('crop_to_fill must be a boolean (maker: boolean, default false)');
        expect(cropToFill.label).toBe('Crop to fill');
        expect(cropToFill.sendAs).toBe('crop_to_fill');
        expect(cropToFill.def).toBe(false);
    });
});

describe('fal-topaz-upscale — nothing is left to a hidden maker default', () => {
    it('with nothing chosen, sends exactly the maker defaults', () => {
        expect(pictureValuesToSend('fal-topaz-upscale', undefined)).toEqual({
            model: 'Wonder 3',
            faceEnhancement: true,
            faceCreativity: 0,
            faceStrength: 0.8,
            enhancementStrength: 'medium', // maker says "When omitted, Topaz auto-configures it" — ours is the middle
            subjectDetection: 'All',
            creativity: 3, // fal publishes no default; ours is the middle of the 1–6 range
            texture: 3, // no maker default; ours is the middle of the 1–5 range
            prompt: '',
            autoprompt: false,
            sharpen: 0.5, // no maker default; ours is the middle of the 0–1 range
            denoise: 0.5,
            detail: 0.5,
            cropToFill: false,
        });
        expect(pictureApiFields('fal-topaz-upscale', undefined)).toEqual({
            model: 'Wonder 3',
            face_enhancement: true,
            face_enhancement_creativity: 0,
            face_enhancement_strength: 0.8,
            enhancement_strength: 'medium',
            subject_detection: 'All',
            creativity: 3,
            texture: 3,
            prompt: '',
            autoprompt: false,
            sharpen: 0.5,
            denoise: 0.5,
            detail: 0.5,
            crop_to_fill: false,
        });
    });

    it("the person's valid choice wins; an invalid one falls back to the maker's default", () => {
        const chosen = {
            model: 'Redefine', creativity: 5, prompt: 'crisp film grain', autoprompt: true,
            faceEnhancement: false, faceCreativity: 0.6, faceStrength: 1, enhancementStrength: 'high',
            subjectDetection: 'Foreground', texture: 5, sharpen: 1, denoise: 0, detail: 0.25, cropToFill: true,
        };
        expect(pictureApiFields('fal-topaz-upscale', chosen)).toEqual({
            model: 'Redefine', creativity: 5, prompt: 'crisp film grain', autoprompt: true,
            face_enhancement: false, face_enhancement_creativity: 0.6, face_enhancement_strength: 1,
            enhancement_strength: 'high', subject_detection: 'Foreground', texture: 5,
            sharpen: 1, denoise: 0, detail: 0.25, crop_to_fill: true,
        });
        expect(pictureApiFields('fal-topaz-upscale', {
            model: 'Gigapixel', creativity: 99, prompt: 42, autoprompt: 'yes',
            faceEnhancement: 'yes', faceCreativity: 7, faceStrength: -1, enhancementStrength: 'extreme',
            subjectDetection: 'Zoom', texture: 0, sharpen: 9, denoise: 'high', detail: -2, cropToFill: 1,
        })).toEqual({
            model: 'Wonder 3',
            face_enhancement: true,
            face_enhancement_creativity: 0,
            face_enhancement_strength: 0.8,
            enhancement_strength: 'medium',
            subject_detection: 'All',
            creativity: 3,
            texture: 3,
            prompt: '',
            autoprompt: false,
            sharpen: 0.5,
            denoise: 0.5,
            detail: 0.5,
            crop_to_fill: false,
        });
    });

    it('info fields are never sent', () => {
        const sent = pictureApiFields('fal-topaz-upscale', undefined)!;
        for (const key of ['redefineOnly', 'wonderOnly', 'subjectDetectionModels', 'recoveryV2Only']) {
            expect(Object.keys(sent)).not.toContain(key);
        }
    });
});

describe('pictureRefusal — loud plain-words reasons for Topaz', () => {
    it('a model outside the 9 choices is refused by label list', () => {
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { model: 'Gigapixel' }))
            .toMatch(/must be one of: Wonder 3\.5, Wonder 3, Wonder 2, Wonder, Recover 3, Standard MAX, Redefine, Recovery V2, Recovery\./);
    });

    it('creativity out of range cites the maker range and default', () => {
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { creativity: 9 }))
            .toMatch(/Creativity goes from 1 to 6, maker's default 3\./);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { creativity: 'high' }))
            .toMatch(/Creativity expects a number/);
    });

    it('the new fields refuse out-of-range, wrong-type and wrong-option values', () => {
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { faceCreativity: 7 }))
            .toMatch(/Face creativity goes from 0 to 1, maker's default 0\./);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { faceStrength: 'strong' }))
            .toMatch(/Face strength expects a number/);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { faceEnhancement: 'maybe' }))
            .toMatch(/Face enhancement expects On or Off/);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { enhancementStrength: 'extreme' }))
            .toMatch(/Enhancement strength must be one of: Low, Medium, High\./);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { subjectDetection: 'Zoom' }))
            .toMatch(/Subject detection must be one of: All, Foreground, Background\./);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { texture: 'smooth' }))
            .toMatch(/Texture expects a number/);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { denoise: 9 }))
            .toMatch(/Denoise goes from 0 to 1, maker's default 0\.5\./);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { cropToFill: 'yes' }))
            .toMatch(/Crop to fill expects On or Off/);
    });

    it('wrong types are refused in plain words', () => {
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { prompt: 42 })).toMatch(/Prompt expects text/);
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { autoprompt: 'yes' })).toMatch(/Autoprompt expects On or Off/);
    });

    it('an unknown key lists what the model has', () => {
        expect(pictureRefusal('Topaz Generative Upscale', 'fal-topaz-upscale', { zoom: 2 }))
            .toMatch(/has no 'zoom' setting.*Model, Face enhancement, Face creativity, Face strength, Enhancement strength/);
    });
});

describe('Creativity slider is centered on the chosen default (owner rule)', () => {
    const k = { min: 1, max: 6, step: 1, def: 3 };
    it('3 sits in the middle; ends are 1 and 6; round-trips', () => {
        expect(strengthToPos(3, k)).toBe(50);
        expect(posToStrength(0, k)).toBe(1);
        expect(posToStrength(100, k)).toBe(6);
        expect(posToStrength(50, k)).toBe(3);
        expect(posToStrength(strengthToPos(5, k), k)).toBe(5);
    });
});

describe('A slider whose default sits ON the min never goes NaN', () => {
    // Face creativity: maker default 0 with range 0–1 — the centered-on-default
    // slider has no left half, so the collapsed side must map flat, not divide by zero.
    const k = { min: 0, max: 1, step: 0.05, def: 0 };
    it('0 is position 0 (not NaN); the right half maps 0→1; round-trips', () => {
        expect(strengthToPos(0, k)).toBe(0);
        expect(Number.isNaN(strengthToPos(0, k))).toBe(false);
        expect(strengthToPos(1, k)).toBe(100);
        expect(posToStrength(0, k)).toBe(0);
        expect(posToStrength(100, k)).toBe(1);
        expect(posToStrength(strengthToPos(0.5, k), k)).toBe(0.5);
    });
});

describe('the Topaz manifest sends the spec fields explicitly', () => {
    const m = getProviderById('fal-topaz-upscale')!;
    const tf = m.requestTransformer!;

    const req = (opts: Record<string, unknown>, prompt = '') =>
        tf({ type: 'image', capability: 'upscale', prompt, image: 'https://example.com/in.png', providerOptions: opts } as never);

    it('carries the maker defaults when nothing is chosen', () => {
        const body = (req({}) as { body: Record<string, unknown> }).body;
        expect(body.model).toBe('Wonder 3');
        expect(body.face_enhancement).toBe(true);
        expect(body.face_enhancement_creativity).toBe(0);
        expect(body.face_enhancement_strength).toBe(0.8);
        expect(body.enhancement_strength).toBe('medium');
        expect(body.subject_detection).toBe('All');
        expect(body.creativity).toBe(3);
        expect(body.texture).toBe(3);
        expect(body.prompt).toBe('');
        expect(body.autoprompt).toBe(false);
        expect(body.sharpen).toBe(0.5);
        expect(body.denoise).toBe(0.5);
        expect(body.detail).toBe(0.5);
        expect(body.crop_to_fill).toBe(false);
        expect(body.upscale_factor).toBe(2);
        expect(body.output_format).toBe('png');
        expect(body.image_url).toBe('https://example.com/in.png');
    });

    it("carries the person's choices and clamps the factor", () => {
        const body = (req({
            model: 'Redefine', creativity: 4, prompt: 'portrait skin', autoprompt: true, upscaleFactor: 9,
            faceEnhancement: false, faceCreativity: 0.6, faceStrength: 1, enhancementStrength: 'high',
            subjectDetection: 'Foreground', texture: 5, sharpen: 0, denoise: 1, detail: 0.25, cropToFill: true,
        }, '') as { body: Record<string, unknown> }).body;
        expect(body.model).toBe('Redefine');
        expect(body.creativity).toBe(4);
        expect(body.prompt).toBe('portrait skin');
        expect(body.autoprompt).toBe(true);
        expect(body.face_enhancement).toBe(false);
        expect(body.face_enhancement_creativity).toBe(0.6);
        expect(body.face_enhancement_strength).toBe(1);
        expect(body.enhancement_strength).toBe('high');
        expect(body.subject_detection).toBe('Foreground');
        expect(body.texture).toBe(5);
        expect(body.sharpen).toBe(0);
        expect(body.denoise).toBe(1);
        expect(body.detail).toBe(0.25);
        expect(body.crop_to_fill).toBe(true);
        expect(body.upscale_factor).toBe(4); // clamped to the 1–4 range
    });

    it('an instruction the caller typed wins over the spec prompt', () => {
        const body = (req({}, 'cinematic detail') as { body: Record<string, unknown> }).body;
        expect(body.prompt).toBe('cinematic detail');
    });
});
