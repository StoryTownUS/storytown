'use client';
import { SETTINGS_TABS, type SettingsTab } from '@/lib/settings-tabs';
import { isPersonalMode, PERSONAL_MODE_LINE } from '@/lib/personal-mode';
import PersonalAccountWho from '@/components/personal-account/PersonalAccountWho';
import { PersonalSignOutButton } from '@/components/personal-account/AccountSection';
import { askConfirm } from '@/components/ui/confirm-host';
import { pickSignOffJoke } from '@/lib/loading-jokes';

import ADSettingsTab from '@/components/settings/ADSettingsTab';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MunicipalityProfile, saveMunicipalityProfile, getMunicipalityProfile } from '@/lib/municipalityStore';
import { UserProviderConfig, getProviderConfig, saveProviderConfig } from '@/lib/providerStore';
import { forgetKeysOnThisBrowser } from '@/lib/user-storage';
import { getCachedGuestPassStatus, type GuestPassStatus } from '@/lib/guest-pass-client';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import ProjectBudgetSection from '@/components/settings/ProjectBudgetSection';
import { BrainAlarmBanner, BrainAlarmField } from '@/components/settings/BrainAlarm';
import { APP_VERSION } from '@/lib/version';
import { useEditorPrefsStore, CARET_STYLE_OPTIONS } from '@/stores/editor-prefs-store';
import CloudStorageMeter from '@/components/settings/CloudStorageMeter';
import { groupManifestsByOrg, type OrgGroup } from '@/components/settings/OrgCard';
import { appToast } from '@/hooks/use-app-toast';
import { PROVIDERS, computeCoverage } from '@/lib/studio-bridge/registry';
import { heldKeyKinds } from '@/lib/studio-bridge/key-access';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { useUsageData, type UsagePeriod } from '@/hooks/useUsageData';
import Fold from '@/components/settings/Fold';
import KeyLines from '@/components/settings/KeyLines';
import ServerSection from '@/components/settings/ServerSection';
import LocalAdSection from '@/components/settings/LocalAdSection';
import AuthorshipTab from '@/components/settings/AuthorshipTab';
import PlanTab from '@/components/settings/PlanTab';
import TrainingTab from '@/components/settings/TrainingTab';
import { planFor, formatBytes, cloudProjectsWords, historyWords, type Plan } from '@/lib/plans';
import { useSettingsWindowSize } from '@/components/settings/useSettingsWindowSize';
import { overviewItems } from '@/lib/settings-ui';
import '@/styles/settings-window.css';
import { readBillingReturn } from '@/lib/billing/stripe-map';
import { LoadingLine } from '@/components/ui/loading-line';

interface SettingsPanelProps {
    onClose: () => void;
    onProfileUpdate?: (profile: MunicipalityProfile) => void;
}

/**
 * How many provider keys the user holds, derived from the manifests (BRIDGE-S1d) — NOT
 * a hand-kept field list (the old one omitted openrouterKey/higgsfieldKey). Local engines
 * (ComfyUI/Ollama) are excluded, matching pre-S1d behavior: they drive `coverage`/
 * `isConnected` through a separate path, not this remote-key count. Exported for tests.
 */
export function computeActiveKeyCount(cfg: UserProviderConfig): number {
    return heldKeyKinds(
        buildKeyBag(cfg as unknown as Record<string, string | undefined>),
    ).filter(k => !k.local).length;
}

type AdminTab = SettingsTab;

/** What the Save button compares (owner 2026-11-06): profile (incl. logo) + provider settings. */
export interface SettingsSnapshot {
    profile: MunicipalityProfile;
    logoPreview: string | null;
    providerConfig: UserProviderConfig;
}

/** Key-order-free JSON; an empty/undefined field equals a missing one (type then clear = undone). */
function stableJson(v: unknown): string {
    if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
    if (v && typeof v === 'object') {
        return `{${Object.keys(v as Record<string, unknown>).sort()
            .filter(k => (v as Record<string, unknown>)[k] !== undefined && (v as Record<string, unknown>)[k] !== '')
            .map(k => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
    }
    return JSON.stringify(v) ?? 'null';
}

/**
 * Did anything in the panel change since it was opened? Save is grey (like Cancel) until this is true,
 * then orange; back to grey when the change is undone. Exported for tests.
 */
export function settingsChanged(opened: SettingsSnapshot | null, now: SettingsSnapshot): boolean {
    if (!opened) return false;
    return stableJson(opened) !== stableJson(now);
}

export default function SettingsPanel({ onClose, onProfileUpdate }: SettingsPanelProps) {
    const { t, locale } = useI18n();
    const { user: authUser, tier, proStorageGb, planKnown, signOut } = useAuth();
    // Personal mode: no account — no name, Pro badge, Plan tab or Sign out; one plain line instead.
    const personal = isPersonalMode();
    const user = personal ? null : authUser;
    // Coming back from Stripe (?billing=…, Job 54) opens straight onto Plan; PlanTab then strips the param.
    const [activeTab, setActiveTab] = useState<AdminTab>(() => {
        if (typeof window === 'undefined') return 'access';
        if (!isPersonalMode() && readBillingReturn(window.location.search)) return 'plan';
        // A one-shot "open on this tab" (the header's ₿ opens Authorship).
        let asked: string | null = null;
        try { asked = sessionStorage.getItem('storytown-settings-tab'); sessionStorage.removeItem('storytown-settings-tab'); } catch { /* private mode */ }
        // H-RUN-60: any tab by id (the AD's openSettings and the ₿ / persona doors all write this one key).
        return SETTINGS_TABS.some((t) => t.id === asked) && !(isPersonalMode() && asked === 'plan') ? asked as AdminTab : 'access';
    });
    // Personal editor preferences (persisted) — surfaced in the Appearance tab.
    const caretStyle = useEditorPrefsStore((s) => s.caretStyle);
    const setCaretStyle = useEditorPrefsStore((s) => s.setCaretStyle);
    const sendErrorReports = useEditorPrefsStore((s) => s.sendErrorReports);
    const setSendErrorReports = useEditorPrefsStore((s) => s.setSendErrorReports);

    const [profile, setProfile] = useState<MunicipalityProfile>({
        city: '',
        state: '',
        department: '',
        audience: '',
        role: '',
    });
    const [logoPreview, setLogoPreview] = useState<string | null>(null);
    const [saved, setSaved] = useState(false);
    const [providerConfig, setProviderConfig] = useState<UserProviderConfig>({ preferredCloud: 'openai' });
    // KEY-G1c B3: cached mirror of GET /api/guest-pass (guest-pass-client.ts) — re-read on
    // every 'provider-keys-changed' tick, same event the key fields already react to.
    const [guestPassStatus, setGuestPassStatus] = useState<GuestPassStatus>({ guest: false });
    // Box beside Sign out — unticked by default (owner: keys are kept unless the user asks).
    const [removeKeysOnSignOut, setRemoveKeysOnSignOut] = useState(false);
    // Resizable window (drag the corner) that remembers its size — Job 48.
    const win = useSettingsWindowSize<HTMLDivElement>();
    const downOnBackdrop = useRef(false);
    // What the panel showed when it opened — Save turns orange only once something differs from it.
    const [opened, setOpened] = useState<SettingsSnapshot | null>(null);

    useEffect(() => {
        const stored = getMunicipalityProfile();
        if (stored) {
            setProfile(stored);
            if (stored.logoUrl) setLogoPreview(stored.logoUrl);
        }
        const config = getProviderConfig();
        setProviderConfig(config);
        setOpened({
            profile: stored ?? { city: '', state: '', department: '', audience: '', role: '' },
            logoPreview: stored?.logoUrl ?? null,
            providerConfig: config,
        });
        setGuestPassStatus(getCachedGuestPassStatus());
        const onKeysChanged = () => {
            setProviderConfig(getProviderConfig());
            setGuestPassStatus(getCachedGuestPassStatus());
        };
        window.addEventListener('provider-keys-changed', onKeysChanged);
        return () => window.removeEventListener('provider-keys-changed', onKeysChanged);
    }, []);

    // AI Activity Monitor — powered by Supabase (source of truth)
    const [channelFilter, setChannelFilter] = useState<string>('all');
    const [usagePeriod, setUsagePeriod] = useState<UsagePeriod>('month');
    const usageChannel = channelFilter === 'all' ? undefined : channelFilter;
    const { stats: aiStats, events: aiLogEvents, loading: aiLoading, error: usageError, refresh: refreshUsage, clear: clearUsageData } = useUsageData(usageChannel, usagePeriod);
    /** An empty Usage list: wait line while reading, the plain error line when the read failed, else `none`. */
    const usageEmpty = (none: string) => (aiLoading ? <LoadingLine /> : usageError ?? none);
    const aiLogs = aiLogEvents as any[];

    const clearAILogs = async () => {
        await clearUsageData();
    };

    const formatDuration = (ms: number) => ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
    const formatTime = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const formatEstCost = (cost: number) => cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`;

    // Save turns orange only when the panel differs from what it opened with (undo → grey again).
    const dirty = settingsChanged(opened, { profile, logoPreview, providerConfig });

    const handleSave = () => {
        saveMunicipalityProfile(profile);
        onProfileUpdate?.(profile);
        saveProviderConfig(providerConfig);
        setSaved(true);
        // Brief "saved" flash, then close — Save means done, not "saved but still here"
        setTimeout(() => { setSaved(false); onClose(); }, 450);
    };

    const handleLogoUpload = (file: File) => {
        if (file.size > 512000) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            const dataUrl = e.target?.result as string;
            setLogoPreview(dataUrl);
            setProfile(prev => ({ ...prev, logoUrl: dataUrl }));
        };
        reader.readAsDataURL(file);
    };

    const handleRemoveLogo = () => {
        setLogoPreview(null);
        setProfile(prev => ({ ...prev, logoUrl: undefined }));
    };

    /* ─── Count active keys (BRIDGE-S1d) — see computeActiveKeyCount above ─── */
    const activeKeyCount = computeActiveKeyCount(providerConfig);

    /* ── envVar ↔ providerConfig field mapping ── */
    const ENV_TO_FIELD: Record<string, keyof UserProviderConfig> = {
        'OPENAI_API_KEY': 'openaiKey',
        'SILICONFLOW_API_KEY': 'siliconflowKey',
        'GOOGLE_AI_API_KEY': 'googleKey',
        'KLING_API_KEY': 'klingKey',
        'REPLICATE_API_TOKEN': 'replicateKey',
        'FAL_KEY': 'falKey',
        'BFL_API_KEY': 'bflKey',
        'RUNWAY_API_KEY': 'runwayKey',
        'ELEVENLABS_API_KEY': 'elevenlabsKey',
        'MINIMAX_API_KEY': 'minimaxKey',
        'STABILITY_API_KEY': 'stabilityKey',
        'HEDRA_API_KEY': 'hedraKey',
        'SYNC_LABS_API_KEY': 'syncLabsKey',
        'AKOOL_API_KEY': 'akoolKey',
        'SUNO_API_KEY': 'sunoKey',
        'LTX_DIRECT_API_KEY': 'ltxDirectKey',
        'ANTHROPIC_API_KEY': 'anthropicKey',
        'OPENROUTER_API_KEY': 'openrouterKey',
        'HIGGSFIELD_API_KEY': 'higgsfieldKey',
        'LUMA_API_KEY': 'lumaKey',
        'TMDB_API_KEY': 'tmdbKey',
        'PEXELS_API_KEY': 'pexelsKey',
        // World Labs "Marble" — 3D world generation for locations (Step Inside).
        // Was missing here, so the pasted key was silently dropped (t_11469acb).
        'WORLDLABS_API_KEY': 'worldlabsKey',
    };
    const envVarToConfigField = (envVar: string): keyof UserProviderConfig | undefined => ENV_TO_FIELD[envVar];

    /**
     * Resolve which UserProviderConfig field an org group's key should be saved to.
     * Prefers the explicit ENV_TO_FIELD map; falls back to the manifest's own
     * `auth.clientField` when that name is a real config field (the manifest is the
     * source of truth, the map is the convenience index). Returns undefined only when
     * NO field can be resolved — the caller must then surface a LOUD error, never drop
     * the paste silently (t_11469acb).
     */
    const resolveGroupConfigField = (group: OrgGroup): { field: keyof UserProviderConfig; via: 'map' | 'manifest' } | undefined => {
        const mapped = envVarToConfigField(group.envVar);
        if (mapped) return { field: mapped, via: 'map' };
        const clientField = group.manifests[0]?.auth?.clientField;
        if (clientField && clientField in providerConfig) {
            return { field: clientField as keyof UserProviderConfig, via: 'manifest' };
        }
        return undefined;
    };

    const resolveConfigKey = (cfg: UserProviderConfig, envVar: string): string | undefined => {
        const field = ENV_TO_FIELD[envVar];
        return field ? (cfg[field] as string | undefined) : undefined;
    };

    /* Build a client-side KeyBag for CapabilityCoverage */
    const envVarKeyBag: Record<string, string | undefined> = {};
    for (const [envVar, field] of Object.entries(ENV_TO_FIELD)) {
        const val = providerConfig[field] as string | undefined;
        if (val && val.length > 0) envVarKeyBag[envVar] = val;
    }
    // Directive #68: local ComfyUI has no key — its "key" is the server URL,
    // gated on the Run Locally toggle. Enables the LOCAL coverage pill.
    if (providerConfig.comfyEnabled) {
        envVarKeyBag['COMFYUI_URL'] = providerConfig.comfyUrl || 'http://localhost:8188';
    }

    /* ═══════════ TAB: ACCESS (Job 48 — approved mockup) ═══════════
       Thin one-line overview → "Run your own server" → "Assistant Director on this computer"
       → Keys (one line per provider, added first, rest behind "Show all"). */
    const isConnected = activeKeyCount > 0;

    // §2: Memoize registry-driven grouping (PROVIDERS is a static array, never changes)
    const orgGroups = useMemo(() => groupManifestsByOrg(PROVIDERS), []);
    const liveGroupCount = orgGroups.filter(g => !g.comingSoon).length;
    // §2: Memoize coverage computation — only recalculate when keys change
    const coverage = useMemo(() => computeCoverage(envVarKeyBag), [envVarKeyBag]);

    /** Server + local-AD changes persist the moment they happen (they must survive closing without Save). */
    const changeConfig = (next: UserProviderConfig) => {
        setProviderConfig(next);
        saveProviderConfig(next);
    };

    /** Save (or remove) one provider's key in the BYOK key bag — the SAME path as before Job 48. */
    const saveGroupKey = (group: OrgGroup, key: string | undefined): boolean => {
        const resolved = resolveGroupConfigField(group);
        if (!resolved) {
            // LOUD, never a silent drop: this provider's key had nowhere to go.
            const msg = `${group.organization}: this provider's key can't be saved (no config field mapped for ${group.envVar || 'no envVar'}).`;
            console.error('[SettingsPanel] unmapped provider key — key NOT saved:', {
                organization: group.organization,
                envVar: group.envVar,
                manifestIds: group.manifests.map(m => m.id),
            });
            appToast.error(msg, 'Report this — the key was not saved.');
            return false;
        }
        // Trim pasted keys (same fix as the googleKey path, b2f719e).
        const nextKey = typeof key === 'string' ? key.trim() : key;
        const updated = { ...providerConfig, [resolved.field]: nextKey || undefined };
        setProviderConfig(updated);
        saveProviderConfig(updated);
        return true;
    };
    /** The saved key for a group — through the same field resolution the save uses. */
    const groupKey = (g: OrgGroup): string | undefined => {
        const f = resolveGroupConfigField(g);
        const v = f ? providerConfig[f.field] : undefined;
        return typeof v === "string" && v.length > 0 ? v : undefined;
    };
    const addedGroupCount = orgGroups.filter(g => !g.comingSoon && !!groupKey(g)).length;

    /** KEY-OR1: one-click OAuth connect for OpenRouter. Ask before replacing an existing key,
     *  BEFORE leaving for openrouter.ai — nothing is saved here, the callback page owns that. */
    const handleConnectOpenRouter = async () => {
        if (providerConfig.openrouterKey) {
            const yes = await askConfirm({ message: 'Replace your current OpenRouter key?', okLabel: 'Replace', danger: true });
            if (!yes) return;
        }
        try {
            const { startConnect } = await import('@/lib/openrouter-connect');
            const { rememberReturnTo } = await import('@/lib/return-to');
            rememberReturnTo(`${window.location.pathname}${window.location.search}`);
            const { authUrl } = await startConnect(window.location.origin);
            window.location.href = authUrl;
        } catch (err) {
            appToast.error('Could not start the OpenRouter connection.', err instanceof Error ? err.message : String(err));
        }
    };

    const renderAccess = () => (
        <div data-testid="settings-access">
            {/* the thin one-line overview */}
            <div className="stw-ov" data-testid="access-overview">
                <span>
                    <span className={`stw-dot${isConnected ? '' : ' off'}`} />
                    <strong>{isConnected ? 'Connected' : 'Not connected'}</strong>
                    {' · '}{isConnected ? `${activeKeyCount} provider${activeKeyCount === 1 ? '' : 's'}` : 'add a key below'}
                </span>
                {overviewItems(coverage).map(it => <span key={it.label}>{it.label} {it.count}</span>)}
            </div>

            <ServerSection config={providerConfig} onChange={changeConfig} />
            <LocalAdSection config={providerConfig} onChange={changeConfig} />

            {guestPassStatus.guest ? (
                // KEY-G1c B3: a guest never sees key fields/test buttons — StoryTown holds the
                // keys on their behalf. One plain line instead (house UI rule: no box, no switch).
                <div className="stw-kr" data-testid="guest-pass-line">
                    <span className="p">
                        {guestPassStatus.active === false
                            ? 'Guest pass · turned off'
                            : 'Guest pass · AI provided by StoryTown · what is used is in Settings → Usage'}
                    </span>
                </div>
            ) : (
                <Fold
                    name="Keys"
                    meta={`${addedGroupCount} of ${liveGroupCount} added`}
                    aside="Paste a key → it saves and checks itself"
                    defaultOpen
                    testId="access-keys"
                >
                    <KeyLines
                        groups={orgGroups}
                        keyFor={groupKey}
                        fieldFor={(g) => resolveGroupConfigField(g)?.field as string | undefined}
                        onSaveKey={saveGroupKey}
                        onConnectOpenRouter={handleConnectOpenRouter}
                    />
                </Fold>
            )}
        </div>
    );

    /* ═══════════ TAB: COST (Live Statement) ═══════════ */

    // Billing dashboard links — built from manifest registry.
    // Keyed by both m.id and m.organization.toLowerCase() because:
    // - Media telemetry rows record `provider` as the manifest id (e.g. 'fal-nano-banana')
    // - LLM telemetry rows record `provider` as the org name (e.g. 'openai')
    // Both key forms resolve to the same billingUrl.
    const PROVIDER_DASHBOARDS: Record<string, string> = {};
    for (const m of PROVIDERS) {
        if (m.billingUrl) {
            PROVIDER_DASHBOARDS[m.id] = m.billingUrl;
            PROVIDER_DASHBOARDS[m.organization.toLowerCase()] = m.billingUrl;
        }
    }

    // v1.22 Usage speaks in names, not internal ids: "fal-topaz-upscale" → "Topaz Upscale · via fal.ai".
    // Read from the bridge registry (bridgedev keeps name/organization clean), so new models need no code here.
    const PROVIDER_LABEL: Record<string, { name: string; org: string }> = {};
    for (const m of PROVIDERS) {
        // older (video) manifests still carry the route in the name ("Kling v2.6 · fal.ai", "Google AI · Veo") — show it once
        const org = m.organization;
        const name = m.name.replace(new RegExp(`\\s*·\\s*${org.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '').replace(/^Google AI\s*·\s*/, '').trim();
        PROVIDER_LABEL[m.id] = { name: name || m.name, org };
    }
    const ORG_LABEL: Record<string, string> = { openai: 'OpenAI', google: 'Google', anthropic: 'Anthropic', openrouter: 'OpenRouter', ollama: 'Ollama (local)', fal: 'fal.ai' };
    // The model that actually RAN (recorded per row) wins over the provider's default name —
    // a Nano Banana Pro run must never read "Nano Banana 2" (honesty law, the owner v1.22).
    const MODEL_NAME: Record<string, string> = {};
    for (const m of PROVIDERS) for (const md of m.models || []) MODEL_NAME[`${m.id}::${md.id}`] = md.name;
    const providerLabel = (id: string, model?: string): string => {
        const p = PROVIDER_LABEL[id];
        const ran = model ? MODEL_NAME[`${id}::${model}`] : undefined;
        if (p && ran) return `${ran} · via ${p.org}`;
        // A provider card totals EVERY model it ran — name the family, not one model.
        if (p && !model) {
            const ms = PROVIDERS.find(m => m.id === id)?.models || [];
            if (ms.length > 1 && new Set(ms.map(x => x.name)).size > 1) {
                const fam = ms.map(x => x.name).reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); }).trim();
                return `${fam.length >= 4 ? fam : p.name} models · via ${p.org}`;
            }
        }
        if (p) {
            // name already says who it is ("ComfyUI (Local)", "Kling AI · v2", "Google AI") → don't repeat the org
            if (p.name.toLowerCase().includes(p.org.toLowerCase().replace(/\.ai$/, ''))) return p.name;
            return `${p.name} · via ${p.org}`;
        }
        return ORG_LABEL[id?.toLowerCase?.()] || id; // LLM rows record the org ('openai')
    };
    const TASK_LABEL: Record<string, string> = {
        'remove-background': 'Remove BG', 'instruct-edit': 'Change', relight: 'Relight', 'image-edit': 'Face',
        upscale: 'Upscale', inpaint: 'Inpaint', outpaint: 'Expand', 'text-to-image': 'Generate',
        'character-composite': 'Recreate', 'character-angle': 'Angle',
        // USAGE-BRAIN: the AD's brain + its side calls read as names, not task ids.
        'assistant-director': 'Assistant Director', 'assistant-director:creative': 'Assistant Director · creative',
        'assistant-director:working': 'Assistant Director · working', 'assistant-director:chore': 'Assistant Director · chore',
        'ad-chat-summary': 'AD chat summary', 'continuity-eye': 'Continuity check',
        'room-reader': 'Read the room', transcribe: 'Listening (Whisper)', chat: 'Chat',
    };
    const taskLabel = (t: string) => TASK_LABEL[t] || t;

    const PERIOD_LABELS: { key: UsagePeriod; label: string }[] = [
        { key: 'today', label: 'Today' },
        { key: 'week', label: 'This Week' },
        { key: 'month', label: 'This Month' },
        { key: 'all', label: 'All Time' },
    ];

    const exportCSV = () => {
        if (!aiLogs.length) return;
        const headers = ['Date', 'Channel', 'Task', 'Provider', 'Model', 'Latency (ms)', 'Est. Cost ($)', 'Success'];
        const rows = aiLogs.map((log: any) => [
            new Date(log.timestamp).toISOString(),
            log.channel,
            log.task,
            providerLabel(log.provider, log.model),
            log.model || '',
            log.latencyMs,
            log.estimatedCost?.toFixed(6) ?? '0',
            log.success ? 'true' : 'false',
        ]);
        const csv = [headers.join(','), ...rows.map((r: any[]) => r.map((c: any) => `"${c}"`).join(','))].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `storytown-usage-${usagePeriod}-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const avgCostPerGen = aiStats && aiStats.totalCalls > 0
        ? aiStats.totalEstCost / aiStats.totalCalls
        : 0;

    /** "Google $19.29 · fal.ai $2.36" — spend per company for the By provider line. */
    const byOrgMeta = (() => {
        if (!aiStats || aiStats.byProvider.length === 0) return 'nothing yet';
        const byOrg = new Map<string, number>();
        for (const p of aiStats.byProvider) {
            const org = PROVIDER_LABEL[p.provider]?.org ?? ORG_LABEL[p.provider?.toLowerCase?.()] ?? p.provider;
            byOrg.set(org, (byOrg.get(org) ?? 0) + p.totalEstCost);
        }
        return [...byOrg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
            .map(([org, usd]) => `${org} ${formatEstCost(usd)}`).join(' · ');
    })();

    /* ═══════════ TAB: USAGE (Job 48 — approved mockup) ═══════════
       Spending cap at the very top → 4 small numbers → Cloud storage / By provider /
       By project / Recent calls, ALL collapsed until clicked. */
    const renderCost = () => (
        <div data-testid="settings-usage">
            {/* Money lives ONLY here (the owner, 2026-10-24): the cap the AD checks before any costly call. */}
            <ProjectBudgetSection />
            {/* AD brain daily alarm (owner 2026-11-11): the amount + the loud line when today passes it. */}
            <BrainAlarmField />
            <BrainAlarmBanner />

            {usageError && !aiLoading && <p className="stw-err" role="alert" data-testid="usage-read-error">{usageError}</p>}
            <div className="stw-stats" data-testid="usage-stats">
                <div><b>{aiStats ? formatEstCost(aiStats.totalEstCost) : '—'}</b>Spent</div>
                <div><b>{aiStats ? aiStats.totalCalls : '—'}</b>Generations</div>
                <div><b>{aiStats && aiStats.totalCalls > 0 ? `${aiStats.successRate}%` : '—'}</b>Worked</div>
                <div><b>{aiStats && aiStats.totalCalls > 0 ? formatEstCost(avgCostPerGen) : '—'}</b>Each</div>
                <div className="stw-period" role="radiogroup" aria-label="Time span">
                    {PERIOD_LABELS.map(p => (
                        <button key={p.key} type="button" role="radio" aria-checked={usagePeriod === p.key}
                            className={usagePeriod === p.key ? 'on' : undefined} onClick={() => setUsagePeriod(p.key)}>
                            {p.label}
                        </button>
                    ))}
                </div>
            </div>
            

            <CloudStorageMeter />

            <Fold name="By provider" meta={byOrgMeta} testId="usage-by-provider">
                {!aiStats || aiStats.byProvider.length === 0 ? <p className="stw-note">{usageEmpty('No calls in this time span.')}</p> : (
                    aiStats.byProvider.map(p => {
                        const dashUrl = PROVIDER_DASHBOARDS[p.provider.toLowerCase()];
                        return (
                            <div key={p.provider} className="stw-row" style={{ gridTemplateColumns: '1fr 60px 70px 80px' }}>
                                <span title={p.provider}>{providerLabel(p.provider)}</span>
                                <span>{p.totalCalls}</span>
                                <span>{formatEstCost(p.totalEstCost)}</span>
                                <span>{dashUrl ? <a href={dashUrl} target="_blank" rel="noopener noreferrer">Their bill ↗</a> : ''}</span>
                            </div>
                        );
                    })
                )}
            </Fold>

            <Fold name="By project" meta={aiStats ? `${aiStats.byProject.length} project${aiStats.byProject.length === 1 ? '' : 's'}` : '—'} testId="usage-by-project">
                {!aiStats || aiStats.byProject.length === 0 ? <p className="stw-note">{usageEmpty('No calls in this time span.')}</p> : (
                    aiStats.byProject.map(p => (
                        <div key={p.projectId} className="stw-row">
                            <span>{p.projectName}</span>
                            <span>{p.totalCalls}</span>
                            <span>{formatEstCost(p.totalEstCost)}</span>
                        </div>
                    ))
                )}
            </Fold>

            <Fold name="Recent calls" meta={aiLogs.length ? `last ${aiLogs.length}` : aiLoading ? <LoadingLine /> : 'none yet'} testId="usage-recent-calls">
                <div className="stw-tools">
                    <div className="stw-pick" role="radiogroup" aria-label="Kind">
                        {['all', 'text', 'image', 'video', 'audio'].map(ch => (
                            <button key={ch} type="button" role="radio" aria-checked={channelFilter === ch}
                                className={channelFilter === ch ? 'on' : undefined} onClick={() => setChannelFilter(ch)}>
                                {ch === 'all' ? 'All' : ch.charAt(0).toUpperCase() + ch.slice(1)}
                            </button>
                        ))}
                    </div>
                    <span className="stw-sp" />
                    <button type="button" className="stw-link" onClick={() => refreshUsage()} disabled={aiLoading}>{aiLoading ? <LoadingLine /> : 'Refresh'}</button>
                    <button type="button" className="stw-link" onClick={exportCSV} disabled={!aiLogs.length}>Export CSV</button>
                    {aiStats && aiStats.totalCalls > 0 && (
                        <button type="button" className="stw-link" onClick={clearAILogs}>{t('settings.clear')}</button>
                    )}
                </div>
                {aiLogs.length === 0 ? <p className="stw-note">{usageEmpty('No AI calls recorded yet.')}</p> : (
                    <table className="stw-calls">
                        <tbody>
                            {aiLogs.map((log: any) => (
                                <tr key={log.id}>
                                    <td>{formatTime(log.timestamp)}</td>
                                    <td>{taskLabel(log.task)}</td>
                                    <td className="m" title={`${log.provider}${log.model ? ` · ${log.model}` : ''}`}>
                                        {providerLabel(log.provider, log.model)}{log.model && log.model !== log.provider && !PROVIDER_LABEL[log.provider] ? ` · ${log.model}` : ''}
                                    </td>
                                    <td className="r">{log.success ? formatDuration(log.latencyMs) : '—'}</td>
                                    <td className="r">{log.estimatedCost > 0 ? formatEstCost(log.estimatedCost) : '—'}</td>
                                    <td className={log.success ? 'r' : 'r no'}>{log.success ? '✓' : '✗ failed'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </Fold>

            {/* Honesty note (the owner, v1.22): small, plain — we track, providers bill. */}
            <p className="stw-note" style={{ marginTop: 10 }}>
                Worked out from each provider&apos;s published prices. You pay each provider directly — their bill is the final word.
            </p>
        </div>
    );

    /* ═══════════ TAB: PLAN — Free / Pro (Job 50; settings/PlanTab.tsx). NOT "Billing" ═══════════ */
    const renderPlan = () => (
        <PlanTab />
    );

    /* ═══════════ TAB: IDENTITY ═══════════ */
    const renderIdentity = () => (
        <div className="admin-tab-content">
            {/* Profile */}
            <div className="settings-section">
                <h3 className="settings-section-title">{t('settings.orgProfile')}</h3>
                <label className="settings-label">{t('settings.studioName')}</label>
                <input className="settings-input" value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} placeholder="e.g. Sunblood Pictures" />
                <label className="settings-label">{t('settings.location')}</label>
                <input className="settings-input" value={profile.state} onChange={(e) => setProfile({ ...profile, state: e.target.value })} placeholder="e.g. Los Angeles, CA" />
                <label className="settings-label">{t('settings.department')}</label>
                <input className="settings-input" value={profile.department} onChange={(e) => setProfile({ ...profile, department: e.target.value })} placeholder="e.g. Feature, Series, Short, Commercial, Music Video" />
                <label className="settings-label">{t('settings.audience')}</label>
                <input className="settings-input" value={profile.audience} onChange={(e) => setProfile({ ...profile, audience: e.target.value })} placeholder="e.g. Drama, Sci-fi, Thriller, Documentary" />
                <label className="settings-label">{t('settings.role')}</label>
                <input className="settings-input" value={profile.role} onChange={(e) => setProfile({ ...profile, role: e.target.value })} placeholder="e.g. Director, Writer, Producer, Cinematographer" />
            </div>

            {/* Logo */}
            <div className="settings-section">
                <h3 className="settings-section-title">{t('settings.orgLogo')}</h3>
                {logoPreview ? (
                    <div className="settings-logo-preview">
                        <img src={logoPreview} alt="Logo" className="settings-logo-img" />
                        <button className="settings-remove-logo" onClick={handleRemoveLogo}>{t('settings.remove')}</button>
                    </div>
                ) : (
                    <div
                        className="logo-upload-zone"
                        onClick={() => {
                            const input = document.createElement('input');
                            input.type = 'file';
                            input.accept = 'image/png,image/jpeg,image/svg+xml';
                            input.onchange = (e) => {
                                const file = (e.target as HTMLInputElement).files?.[0];
                                if (file) handleLogoUpload(file);
                            };
                            input.click();
                        }}
                    >
                        <div className="logo-upload-placeholder">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="17 8 12 3 7 8" />
                                <line x1="12" y1="3" x2="12" y2="15" />
                            </svg>
                            <span>{t('settings.uploadLogo')}</span>
                        </div>
                    </div>
                )}
            </div>

            {/* Preferences */}
            <div className="settings-section">
                <h3 className="settings-section-title">{t('settings.preferences')}</h3>
                {/* REPORTS-B2: same on/off control as Plan → research (.stw-line + .stw-tg). Saves at once (store). */}
                <div className="stw-line" style={{ alignItems: 'flex-start' }} data-testid="settings-error-reports">
                    <button
                        type="button"
                        role="switch"
                        aria-checked={sendErrorReports}
                        aria-label="Send error reports automatically"
                        className={`stw-tg${sendErrorReports ? ' on' : ''}`}
                        onClick={() => setSendErrorReports(!sendErrorReports)}
                        data-testid="settings-error-reports-toggle"
                    />
                    <span>
                        <span>Send error reports automatically</span>
                        <br />
                        <span className="stw-note">Only the error message and where it happened — never your script, pictures, prompts or keys.</span>
                    </span>
                </div>
                <div className="settings-pref-row">
                    <span>{t('settings.resetData')}</span>
                    <button
                        className="settings-danger-btn"
                        onClick={async () => {
                            if (!(await askConfirm({ message: 'Clear ALL saved data? This deletes every project, media, and setting. This cannot be undone.', okLabel: 'Clear everything', danger: true }))) return;

                            // 1. Clear localStorage (settings, preferences, legacy data)
                            localStorage.clear();

                            // 2. Delete all storytown IndexedDB databases
                            try {
                                const dbs = await indexedDB.databases();
                                for (const db of dbs) {
                                    if (db.name && (
                                        db.name.includes('storytown') ||
                                        db.name.includes('video-editor')  // OpenCut orphans
                                    )) {
                                        indexedDB.deleteDatabase(db.name);
                                    }
                                }
                            } catch { /* indexedDB.databases() not supported in all browsers */ }

                            // 3. Delete all disk projects
                            try {
                                const res = await fetch('/api/project/list');
                                if (res.ok) {
                                    const { projects } = await res.json();
                                    for (const p of projects || []) {
                                        await fetch(`/api/project/list?name=${encodeURIComponent(p.folderName || p.name)}`, { method: 'DELETE' });
                                    }
                                }
                            } catch { /* non-fatal */ }

                            // 4. Full reload
                            window.location.reload();
                        }}
                    >{t('settings.clearStorage')}</button>
                </div>
            </div>
        </div>
    );

    /* ═══════════ APPEARANCE — personal editor customization ═══════════ */
    const renderAppearance = () => (
        <div className="admin-tab-content">
            <div className="settings-section">
                <h3 className="settings-section-title">Theme</h3>
                <div className="settings-pref-row">
                    <span>{t('settings.theme')}</span>
                    <div className="settings-theme-btns">
                        <button
                            className={`settings-theme-btn ${typeof window !== 'undefined' && document.documentElement.getAttribute('data-theme') !== 'dark' ? 'active' : ''}`}
                            onClick={() => { document.documentElement.setAttribute('data-theme', 'light'); localStorage.setItem('storytellingTown_theme', 'light'); }}
                        >{t('settings.light')}</button>
                        <button
                            className={`settings-theme-btn ${typeof window !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark' ? 'active' : ''}`}
                            onClick={() => { document.documentElement.setAttribute('data-theme', 'dark'); localStorage.setItem('storytellingTown_theme', 'dark'); }}
                        >{t('settings.dark')}</button>
                    </div>
                </div>
            </div>

            <div className="settings-section">
                <h3 className="settings-section-title">Writing cursor</h3>
                <p className="settings-section-desc" style={{ marginTop: 0, marginBottom: 12, fontSize: 12.5, color: 'var(--muted-foreground, #8b909a)' }}>
                    The caret marks where you're typing in the Writer's Room. Pick a style that's
                    easy for your eyes to follow. Saved for you across every script.
                </p>
                <div className="settings-caret-grid">
                    {CARET_STYLE_OPTIONS.map(opt => (
                        <button
                            key={opt.value}
                            className={`settings-caret-card ${opt.value === caretStyle ? 'settings-caret-card--active' : ''}`}
                            onClick={() => setCaretStyle(opt.value)}
                            aria-pressed={opt.value === caretStyle}
                        >
                            <span className={`spe-caret-swatch spe-caret-swatch--${opt.value}`} aria-hidden="true" />
                            <span className="settings-caret-card-text">
                                <span className="settings-caret-card-name">{opt.label}</span>
                                <span className="settings-caret-card-desc">{opt.hint}</span>
                            </span>
                            {opt.value === caretStyle && <span className="settings-caret-card-check">✓</span>}
                        </button>
                    ))}
                </div>
                <p className="settings-caret-note">
                    Tip: the block and underscore styles are the hardest to lose. If a block still
                    looks thin, your browser doesn't support that shape yet — the colored bars work
                    everywhere.
                </p>
            </div>
        </div>
    );


    // Tab order (owner, 2026-11-05): ALPHABETICAL by the label the user sees, so new tabs fall into place.
    // "Plan" is the final name (owner, plan-billing spec §2). Never "Billing", never "Pro".
    const TABS: { id: AdminTab; label: string }[] = [...SETTINGS_TABS].filter((t) => !(personal && t.id === 'plan')).sort((a, b) => a.label.localeCompare(b.label));

    const panel = (
        <div
            className="stw-backdrop"
            // Close only on a real click OUTSIDE: pressed AND released on the backdrop. A drag that starts in the
            // window (resizing, selecting text) and ends outside must not close Settings.
            onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
            onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) onClose(); downOnBackdrop.current = false; }}
        >
            <div
                ref={win.ref}
                className="stw settings-panel"
                style={win.style as React.CSSProperties}
                role="dialog"
                aria-label="Settings"
                onClick={(e) => e.stopPropagation()}
                data-testid="settings-window"
            >
                <div className="stw-hd" onPointerDown={win.onMoveStart} title="Drag to move">
                    <span className="app-header-brand" title={`Story Town ${APP_VERSION}`}>
                        <span className="app-header-brand__name">Story Town</span>
                        {user && !planKnown && <LoadingLine />}
                        {user && planKnown && planFor(tier).name === 'Pro' && <ProBadge plan={planFor(tier, proStorageGb)} />}
                        <span className="app-header-brand__version">{APP_VERSION}</span>
                    </span>
                    <span className="stw-sp" />
                    {user && (
                        <span className="stw-u">
                            {user.user_metadata?.avatar_url && (
                                <img src={user.user_metadata.avatar_url} alt="" className="stw-av" referrerPolicy="no-referrer" />
                            )}
                            {user.user_metadata?.full_name || user.email}
                            <span className="stw-dot" style={{ marginLeft: 8 }} />
                        </span>
                    )}
                    <button type="button" className="stw-x" onClick={onClose} aria-label="Close">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                <div className="stw-tabs" role="tablist">
                    {TABS.map(tab => (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === tab.id}
                            className={activeTab === tab.id ? 'on' : undefined}
                            onClick={() => setActiveTab(tab.id)}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <div className="stw-body">
                    {activeTab === 'access' && renderAccess()}
                    {activeTab === 'cost' && renderCost()}
                    {activeTab === 'identity' && renderIdentity()}
                    {activeTab === 'appearance' && renderAppearance()}
                    {activeTab === 'ad' && <ADSettingsTab />}
                    {activeTab === 'plan' && !personal && renderPlan()}
                    {activeTab === 'authorship' && <AuthorshipTab />}
                    {activeTab === 'training' && <TrainingTab />}
                </div>

                <div className="stw-grip" aria-hidden="true">◢ drag the corner to make the window bigger</div>
                <div className="stw-ft">
                    {user && (
                        <button
                            type="button"
                            className="stw-btn"
                            onClick={async () => {
                                // Owner 2026-11-03: plain sign-out = JUST the joke (keys staying is implied).
                                // The full sign-out still says the keys go — that one destroys something.
                                const joke = pickSignOffJoke(locale);
                                const ask = removeKeysOnSignOut
                                    ? { message: 'Sign out and remove your API keys from this browser? You\'ll paste them again next time.', aside: joke }
                                    : { message: joke };
                                if (await askConfirm({ ...ask, okLabel: 'Sign out' })) {
                                    // Owner 2026-11-03: the box beside Sign out = a complete sign-out (keys removed too).
                                    if (removeKeysOnSignOut) forgetKeysOnThisBrowser();
                                    await signOut();
                                    // Full reload — destroy all React state, re-enter at Welcome
                                    window.location.replace('/');
                                }
                            }}
                        >
                            Sign out
                        </button>
                    )}
                    {user && (
                        <label className="stw-check" title="For shared computers: signing out also deletes your API keys from this browser">
                            <input
                                type="checkbox"
                                checked={removeKeysOnSignOut}
                                onChange={e => setRemoveKeysOnSignOut(e.target.checked)}
                            />
                            Also remove my keys
                        </label>
                    )}
                    {personal && <PersonalSignOutButton />}
                    {personal && <span className="stw-note" data-testid="personal-mode-line">{PERSONAL_MODE_LINE}<PersonalAccountWho /></span>}
                    <span className="stw-sp" />
                    <button type="button" className="stw-btn" onClick={onClose}>{t('settings.cancel')}</button>
                    {/* Owner 2026-11-06: Save is grey like Cancel until something changed, then orange. */}
                    <button type="button" className={`stw-btn${dirty || saved ? ' g' : ''}`} onClick={handleSave}
                        data-testid="settings-save" data-changed={dirty ? 'true' : 'false'}>
                        {saved ? t('settings.saved') : t('settings.save')}
                    </button>
                </div>
            </div>
        </div>
    );

    // Portal to document.body so we're a sibling of the editor portal,
    // not trapped inside __next's stacking context.
    if (typeof document !== 'undefined') {
        return createPortal(panel, document.body);
    }
    return panel;
}

/** Owner 2026-11-02: "Story Town Pro" — shimmering "Pro" right after the logo (Pro users only).
 *  HOVER (or keyboard focus) shows what Pro includes. */
function ProBadge({ plan }: { plan: Plan }) {
    const [open, setOpen] = useState(false);
    return (
        <span className="stw-pro" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
            onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} tabIndex={0} aria-label="What Pro includes" data-testid="pro-badge">
            <span className="app-header-brand__name">Pro</span>
            {open && (
                <span className="stw-pro-pop" role="tooltip">
                    <strong>Pro</strong>
                    <span>{formatBytes(plan.bytes)} cloud</span>
                    <span>{cloudProjectsWords(plan)}</span>
                    <span>{historyWords(plan)}</span>
                </span>
            )}
        </span>
    );
}
