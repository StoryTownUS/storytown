import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TimelineThumb } from '@/components/vpb/ltx/timeline-thumb';

describe('timeline thumb picture', () => {
  it('is not natively draggable, so grabbing the clip by its picture moves the clip', () => {
    const html = renderToStaticMarkup(
      createElement(TimelineThumb, { videoUrl: '', trimStart: 0, fallbackSrc: '/thumb.jpg', height: 40 }),
    );
    expect(html).toContain('<img');
    expect(html).toContain('draggable="false"');
  });
});
