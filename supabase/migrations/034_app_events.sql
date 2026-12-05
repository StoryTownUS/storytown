-- 034_app_events.sql — X-Ray step 2: one record of what the app did, for every signed-in account (beta).
-- Owner decision 2026-12-01: during the beta every session is recorded to improve the app.
-- One row = one thing that happened: a page opened, a button's action, an AI call, a server answer, an error,
-- an AD tool step. Rows of one browser session share session_id; AD rows also carry the AD session + turn so the
-- Run map, the AD tab and the X-Ray read ONE truth.
-- Written ONLY by the server (service role), never straight from a browser: RLS on, no policies, no grants.
-- Never holds keys or passwords: the app scrubs every value before it is sent (same scrub as the AD record).
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS public.app_events (
    id             uuid PRIMARY KEY,                       -- made by the app, so a double send is refused
    user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    session_id     uuid NOT NULL,                          -- one browser session (tab open → close)
    ad_session_id  uuid,                                   -- set when it happened inside an AD turn
    ad_turn        integer,
    project_id     text,
    page           text,                                   -- section: write / visualize / muybridge / settings …
    kind           text NOT NULL CHECK (kind IN ('page', 'action', 'ai-call', 'server', 'error', 'ad-step')),
    name           text NOT NULL CHECK (char_length(name) <= 200),   -- plain label: "Make a Bible card's picture", "/api/ai/image"
    part           text,                                   -- X-Ray part id (xray/systems.json), e.g. "muybridge"
    code_path      text,                                   -- the file that ran, when known
    level          text NOT NULL DEFAULT 'ok' CHECK (level IN ('ok', 'question', 'warning', 'error')),
    status         integer,                                -- server answer code, when there is one
    ms             integer,
    cost           numeric,
    detail         jsonb NOT NULL DEFAULT '{}' CHECK (octet_length(detail::text) <= 16384),
    client_at      timestamptz NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_events_user    ON public.app_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_events_session ON public.app_events(session_id, client_at);
CREATE INDEX IF NOT EXISTS idx_app_events_ad      ON public.app_events(ad_session_id, ad_turn) WHERE ad_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_app_events_part    ON public.app_events(part, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_events_trouble ON public.app_events(created_at DESC) WHERE level IN ('warning', 'error');

ALTER TABLE public.app_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_events FROM anon, authenticated;
