/* Speed limiter alarm (owner GO 2026-11-23; live: Upstash gone, "Redis error … failing open: fetch failed" 7×/h, nobody
   noticed). Fail-open stays; the app's own #app-errors reporter (sendErrorReport) gets ONE plain line per server
   instance per 6 h — never the database address or token. No network: Upstash + Discord are mocked. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ sent: [] as unknown[] }));
vi.mock('@upstash/redis', () => ({ Redis: class { constructor(_o: unknown) {} } }));
vi.mock('@upstash/ratelimit', () => {
    class Ratelimit {
        static slidingWindow() { return {}; }
        async limit() { throw new Error('fetch failed https://secret-db.upstash.io?token=abc'); }
    }
    return { Ratelimit };
});
vi.mock('@/lib/reports/discord-server', () => ({ sendErrorReport: async (p: unknown) => { h.sent.push(p); return { result: 'posted' }; } }));

const URL_ = 'https://secret-db.upstash.io';
process.env.KV_REST_API_URL = URL_;
process.env.KV_REST_API_TOKEN = 'tok-secret';

import { rateLimit, SPEED_LIMITER_ALARM, ALARM_EVERY_MS, _resetSpeedLimiterAlarmForTests } from '@/lib/rate-limit';

const req = () => new Request('http://localhost/api/x', { headers: { host: 'storytown.test' } });
const flush = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => { h.sent.length = 0; _resetSpeedLimiterAlarmForTests(); vi.useRealTimers(); });

describe('rate limiter: fail-open, but loud', () => {
    it('Redis unreachable → not limited, ONE #app-errors line, never the URL / token', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect((await rateLimit(req(), 'chat')).limited).toBe(false);
        expect((await rateLimit(req(), 'generate-image')).limited).toBe(false);
        await flush();
        expect(h.sent).toHaveLength(1);
        expect(h.sent[0]).toMatchObject({ message: SPEED_LIMITER_ALARM, source: 'rate-limit', host: 'storytown.test' });
        expect(SPEED_LIMITER_ALARM).toBe("The speed limiter can't reach its database (Upstash) — requests are not limited. Check Vercel → Storage.");
        const all = JSON.stringify(h.sent) + JSON.stringify(warn.mock.calls);
        expect(all).not.toContain('secret-db');
        expect(all).not.toContain('tok-secret');
        warn.mockRestore();
    });
    it('again after 6 hours, not before', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const t0 = Date.now();
        const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
        await rateLimit(req(), 'chat');
        now.mockReturnValue(t0 + ALARM_EVERY_MS - 1);
        await rateLimit(req(), 'chat');
        now.mockReturnValue(t0 + ALARM_EVERY_MS);
        await rateLimit(req(), 'chat');
        now.mockRestore();
        await flush();
        expect(h.sent).toHaveLength(2);
    });
});
