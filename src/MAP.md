# Source folders

- `app/` — Next routes and layouts, including public pages under `landing/`.
- `middleware.ts` — host/public-page routing and existing security/auth gates. CSP: `cspDirectives(strict)` → enforced
  `Content-Security-Policy` + stricter Report-Only copy; `CSP_ENFORCE=false` = report-only only (lock: security-hardening-2).
- `lib/`, `hooks/`, `stores/`, `components/` — application implementation; see local maps.

## Traps
- Public `/terms` maps to `/landing/terms`; public legal-copy work does not authorize app behavior changes.
- A new host the BROWSER fetches/frames (maker CDN, iframe, websocket) must be added to middleware's CSP, or the
  enforced CSP blocks it. `https:` does not cover `wss:`; a blob: worker inherits the page's CSP.
