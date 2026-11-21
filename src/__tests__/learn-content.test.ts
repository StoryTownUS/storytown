import { describe, it, expect } from 'vitest';
import { searchGuides, topicsWithGuides, guides, TOPICS, type Guide } from '@/app/landing/learn/content';

const g = (id: string, topic: Guide['topic'], title: string, stepText = ''): Guide =>
    ({ id, topic, title, summary: '', intro: '', steps: [{ title: 's', text: stepText }], tips: [] });
const list = [g('a', 'Write', 'Write a logline'), g('b', 'Training', 'Train a LoRA', 'Click Caption all'), g('c', 'Write', 'Screenplay')];

describe('Learn search + topics', () => {
    it('matches title and step text, every word, case-insensitive', () => {
        expect(searchGuides('lora', list).map(x => x.id)).toEqual(['b']);
        expect(searchGuides('CAPTION all', list).map(x => x.id)).toEqual(['b']);
        expect(searchGuides('caption logline', list)).toEqual([]);
        expect(searchGuides('   ', list)).toEqual([]);
    });
    it('groups by topic in TOPICS order and hides empty topics', () => {
        expect(topicsWithGuides(list).map(t => [t.topic, t.guides.map(x => x.id)])).toEqual([['Write', ['a', 'c']], ['Training', ['b']]]);
    });
    it('Train a LoRA is the first Docs guide, under Training', () => {
        expect(guides[0]).toMatchObject({ id: 'train-a-lora', topic: 'Training' });
        expect(guides.every(x => TOPICS.includes(x.topic))).toBe(true);
    });
});
