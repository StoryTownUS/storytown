/* ═══════════════════════════════════════════════════════════════
   Admin accounts — who sees the owner-only parts of the app.
   ONE file; every gate reads it. Emails are lowercase.
   Safe to import from client and server (no secrets in it): the real
   checks still run on the server against the VERIFIED sign-in token.

   ADMIN_EMAILS  — everything: all /observability tabs, the Lab.
   XRAY_VIEWERS  — the X-Ray tab of /observability only (the admins +
                   the X-Ray developer). They never see users' data.

   The emails come from config, never from this file (repo-clean 2026-11-20):
     NEXT_PUBLIC_ADMIN_EMAILS — comma-separated admins. NEXT_PUBLIC_ because the
                                Lab page gate runs in the browser (the server
                                re-checks the verified token anyway).
     XRAY_VIEWER_EMAILS       — comma-separated extra X-Ray viewers (server only).
   Unset → nobody is an admin: /observability and the Lab 404 for everyone.
   ═══════════════════════════════════════════════════════════════ */

function emailList(raw: string | undefined): string[] {
    return (raw ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export const ADMIN_EMAILS: readonly string[] = emailList(process.env.NEXT_PUBLIC_ADMIN_EMAILS);

export const XRAY_VIEWERS: readonly string[] = [
    ...ADMIN_EMAILS,
    ...emailList(process.env.XRAY_VIEWER_EMAILS),
];

export function isAdminEmail(email: string | null | undefined): boolean {
    return !!email && ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export function isXRayViewerEmail(email: string | null | undefined): boolean {
    return !!email && XRAY_VIEWERS.includes(email.trim().toLowerCase());
}
