'use client';

/* Settings → Plan (Job 50; Pro storage slider Job 53; Stripe Job 54; layout + in-app change Job 55).
 * Top to bottom: the pitch (PLAN_MOTTO + NO_FEES_LINE), then the Pro block — ONE top row (Monthly/Yearly
 * toggle · price · the ONE action button, visible in the smallest window; owner 2026-11-06), the renewal
 * note right under it, THEN the storage slider — then the research switch, Cloud storage LAST.
 * Everything plan-shaped comes from `@/lib/plans` (the ONE source) — no numbers or prices typed here.
 * Free → Upgrade → Stripe Checkout. Pro → the slider + yearly/monthly pick the new plan HERE; the button
 * ("Change to 100 GB · <price>/yr") opens Stripe on its confirm page ONLY; "Switch to Free" opens its cancel
 * page ONLY (owner: people must not wander around inside Stripe). Coming back (?billing=…) re-reads the
 * plan and says ONE plain line. Errors are shown plain and red. No secret ever reaches this file. */

import { useEffect, useState, useSyncExternalStore } from 'react';
import Fold from '@/components/settings/Fold';
import CloudStorageMeter from '@/components/settings/CloudStorageMeter';
import ProStorageSlider from '@/components/settings/ProStorageSlider';
import { useAuth } from '@/lib/auth';
import { startCheckout, openBillingPortal, changeProPlan, switchToFree, fetchCurrentSubscription } from '@/lib/billing/billing-client';
import { useBillingReturn } from '@/lib/billing/use-billing-return';
import { planActionFor, SWITCH_TO_FREE_NOTE, planLine, isProGivenFree, PRO_GIVEN_FREE_LINE, proGiftLine, type CurrentSubscription } from '@/lib/billing/plan-change';
import type { BillingInterval } from '@/lib/billing/stripe-map';
import { useResearchConsent, RESEARCH_CONSENT_LABEL, RESEARCH_CONSENT_OFF_NOTE } from '@/lib/research-consent';
import {
    planFor, PRO_DEFAULT_STOP, proStorageStop, proStopLabel, proChargeWords,
    NO_FEES_LINE, PLAN_MOTTO, formatBytes, yearlySavingPercent, PAYMENTS_OPEN, PAYMENTS_SOON_NOTE,
    PRO_STORAGE_STOPS, maxYearlySavingPercent, PLAN_READ_ERROR_LINE,
} from '@/lib/plans';
import { PageWaiting } from '@/components/ui/page-loader';
import { askConfirm } from '@/components/ui/confirm-host';
import { giftDateWords, PRO_GIFT_STUDY_OFF_ASK } from '@/lib/pro-gift';
import { getCachedGuestPassStatus } from '@/lib/guest-pass-client';
import { GUEST_RECORD_LINE } from '@/lib/assistant-director/recorded-accounts';

type Busy = 'checkout' | 'change' | 'free' | 'portal' | null;

/** guest-pass-client fires this when the cached guest status changes (it may arrive after the tab opens). */
const onGuestStatus = (cb: () => void) => {
    window.addEventListener('provider-keys-changed', cb);
    return () => window.removeEventListener('provider-keys-changed', cb);
};

export default function PlanTab() {
    const { user, tier, proStorageGb, proStorageError, giftUntil, giftError, refreshTier, planKnown, tierError } = useAuth();
    const plan = planFor(tier, proStorageGb);
    const isFree = plan.id === 'free';
    // Pro (Job 53): one plan, the user slides to the space they need. Free starts at the 10 GB
    // minimum; a Pro user starts on THEIR stop.
    const currentGb = proStorageStop(proStorageGb).gb;
    const [pickedGb, setPickedGb] = useState<number | null>(null);
    const shownGb = pickedGb ?? (isFree ? PRO_DEFAULT_STOP.gb : currentGb);
    const shownStop = proStorageStop(shownGb);
    const research = useResearchConsent(user?.id);
    const guest = useSyncExternalStore(onGuestStatus, () => getCachedGuestPassStatus().guest, () => false);

    // Job 55 — a Pro user's live subscription (interval + end date) from Stripe, so the button knows
    // "Your current plan". Failure is loud; the button then waits rather than offer a maybe-no-op.
    const [sub, setSub] = useState<CurrentSubscription | null | undefined>(undefined);
    const [subError, setSubError] = useState<string | null>(null);
    useEffect(() => {
        if (!user || isFree) { setSub(undefined); return; }
        if (!PAYMENTS_OPEN) { setSub(null); return; } // nothing to ask Stripe until payments open
        let alive = true;
        fetchCurrentSubscription()
            .then(s => { if (alive) { setSub(s); setSubError(null); } })
            .catch((err: unknown) => {
                const msg = err instanceof Error ? err.message : String(err);
                console.error('[plan] Could not read your subscription from Stripe:', msg);
                if (alive) { setSub(null); setSubError(msg); }
            });
        return () => { alive = false; };
    }, [user, isFree, proStorageGb]);

    // Yearly is the default for everyone; the user's own interval only decides "Your current plan".
    const [pickedInterval, setPickedInterval] = useState<BillingInterval | null>(null);
    // Owner 2026-11-02: always opens on Yearly and never flips by itself when Stripe answers late.
    const interval: BillingInterval = pickedInterval ?? 'yearly';
    const [busy, setBusy] = useState<Busy>(null);
    const [billingError, setBillingError] = useState<string | null>(null);
    const returned = useBillingReturn(refreshTier, { tier, gb: proStorageGb, endsAt: sub?.endsAt ?? null });

    // "Pro, given free" (Pro set by hand, Stripe says no subscription): normal Pro view, but the size
    // buttons start a NEW subscription via Checkout — /api/billing/change would 404 "No subscription".
    const givenFree = isProGivenFree({ isFree, paymentsOpen: PAYMENTS_OPEN, sub, subError });

    // sub === undefined → still asking Stripe (button waits); null → unknown (error shown) — compare by size only.
    const rawAction = planActionFor({
        isFree,
        signedIn: !!user,
        picked: { gb: shownStop.gb, interval },
        current: isFree || givenFree ? null : { gb: currentGb, interval: sub === undefined ? null : (sub?.interval ?? interval) },
    });
    // Payments closed → same button, same price, but it can't be pressed; the note says why.
    const action = PAYMENTS_OPEN || rawAction.kind === 'current' ? rawAction : { ...rawAction, disabled: true };

    const go = (what: Exclude<Busy, null>) => {
        setBillingError(null);
        setBusy(what);
        const run = what === 'checkout' ? startCheckout(shownStop.gb, interval)
            : what === 'change' ? changeProPlan(shownStop.gb, interval)
            : what === 'free' ? switchToFree()
            : openBillingPortal();
        run.catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[plan] ${what} failed:`, msg);
            setBillingError(msg);
            setBusy(null);
        });
        // On success the page is leaving for Stripe — stay "busy" so nobody clicks twice.
    };

    // GIVE PRO: the free Pro is part of the research study — switching the study off while gifted asks first
    // (danger), then the server ends the gift (migration 029 trigger) and the tier is re-read so Plan shows Free.
    const toggleResearch = async () => {
        if (research.on === null) return;
        if (research.on && giftUntil) {
            if (!(await askConfirm({ ...PRO_GIFT_STUDY_OFF_ASK }))) return;
            await research.set(false);
            await refreshTier();
            return;
        }
        await research.set(!research.on);
    };

    const savePct = yearlySavingPercent(shownGb); // computed from PRO_STORAGE_STOPS, follows the slider
    const buttonLabel = busy === 'checkout' ? 'Opening checkout…' : busy === 'change' ? 'Opening Stripe…' : action.label;
    const quietButton = action.kind === 'current' || action.kind === 'checking';

    // Slow internet (owner 2026-11-29): the plan isn't read yet → the tab waits (horse), never shows Free's "Upgrade".
    if (user && !planKnown) return <PageWaiting label="Plan" line="Reading your plan…" />;

    return (
        <div data-testid="settings-plan">
            {/* Owner 2026-11-02: the pitch goes first, right under the tabs — no repeated "Pro" lines. */}
            <div className="stw-plan-pitch" data-testid="plan-overview">
                <p className="stw-plan-motto" data-testid="plan-motto">{PLAN_MOTTO}</p>
                <p className="stw-plan-nofees" data-testid="plan-no-fees">{NO_FEES_LINE}</p>
                {!user && <p className="stw-note">Sign in to use the cloud</p>}
            </div>

            {returned && (
                <p className="stw-plan-return" style={returned.bad ? { color: 'var(--stw-bad)' } : undefined} role="status" data-testid="plan-billing-return">
                    {returned.text}
                </p>
            )}

            <div className="stw-pro-block" data-testid="plan-pro-offer">
                {/* Owner 2026-11-06 (mockup plan-mockup.html): ONE top row = Monthly | Yearly toggle, the price,
                    the buy button — visible without scrolling in the smallest window. Renewal note right under it;
                    the storage slider below that, then every size's price. */}
                <div className="stw-pro-row" data-testid="plan-pro-row">
                    <div className="stw-seg" role="radiogroup" aria-label="Pay yearly or monthly" data-testid="plan-prices">
                        {(['monthly', 'yearly'] as const).map(id => (
                            <button key={id} type="button" role="radio" aria-checked={interval === id}
                                className={interval === id ? 'on' : undefined}
                                onClick={() => setPickedInterval(id)} data-testid={`plan-price-${id}`}>
                                {id === 'yearly' ? 'Yearly' : 'Monthly'}
                            </button>
                        ))}
                    </div>
                    <div className="stw-pro-left">
                        <div className="stw-bigprice" data-testid="plan-big-price">
                            {interval === 'yearly' && <s className="stw-was" data-testid="plan-was-price">${shownStop.monthly}</s>}
                            <b>${interval === 'yearly' ? shownStop.yearlyPerMonth : shownStop.monthly}</b><span>/ month</span>
                            {interval === 'yearly' && savePct > 0 && <span className="stw-bigsave" data-testid="plan-big-save">Save {savePct}%</span>}
                        </div>
                    </div>
                    <div className="stw-pro-right">
                        <button
                            type="button"
                            className={`stw-btn stw-btn-big${quietButton ? '' : ' g'}`}
                            disabled={action.disabled || busy !== null}
                            onClick={() => go(action.kind === 'upgrade' ? 'checkout' : 'change')}
                            data-testid={isFree ? 'plan-upgrade' : 'plan-change'}
                        >
                            {busy ? buttonLabel : action.kind === 'upgrade' ? `Choose ${proStopLabel(shownStop)}` : buttonLabel}
                        </button>
                    </div>
                </div>
                <div className="stw-pro-under">
                    <span className="stw-note" data-testid="plan-yearly-save">Save up to {maxYearlySavingPercent()}% yearly</span>
                    <span className="stw-note stw-pro-renew" data-testid={isFree ? 'plan-upgrade-note' : 'plan-change-note'}>
                        {!user ? 'Sign in to upgrade'
                            : !PAYMENTS_OPEN && !quietButton ? PAYMENTS_SOON_NOTE
                            : quietButton ? 'Slide or pick yearly / monthly to change'
                            : `${proStopLabel(shownStop)} · ${proChargeWords(shownStop.gb, interval)} + tax · renews ${interval === 'yearly' ? 'yearly' : 'monthly'} until you cancel`}
                    </span>
                </div>

                <ProStorageSlider gb={shownGb} onChange={setPickedGb} currentGb={isFree ? null : currentGb} showSave={interval === 'yearly'} />

                <div className="stw-note stw-pro-detail" data-testid="plan-price-detail">
                    {interval === 'yearly'
                        ? <>Billed ${shownStop.yearlyTotal} yearly — you keep ${shownStop.monthly * 12 - shownStop.yearlyTotal} a year · Monthly billing: ${shownStop.monthly}/mo</>
                        : <>Billed monthly · Yearly: ${shownStop.yearlyPerMonth}/mo (${shownStop.yearlyTotal}/yr) — save {savePct}%</>}
                </div>

                <div className="stw-allprices" data-testid="plan-all-prices">
                    {PRO_STORAGE_STOPS.map(st => (
                        <button key={st.gb} type="button" className={st.gb === shownStop.gb ? 'on' : undefined} onClick={() => setPickedGb(st.gb)}>
                            {proStopLabel(st)} · {interval === 'yearly' ? `$${st.yearlyTotal}/year` : `$${st.monthly}/month`}
                        </button>
                    ))}
                </div>

                {!isFree && (
                    // Owner rule (hard): cancelling is as easy as buying — a real, visible button; one click
                    // here → Stripe's cancel page (no retention flow requested) → one click → done.
                    <div className="stw-line stw-pro-free" data-testid="plan-free-row">
                        {/* Give Pro (owner 2026-11-18): a live gift has no payment, so "Switch to Free" and
                            "Card & invoices" go nowhere — hidden while the gift is on. The user can still end it
                            by switching the study off (asked first). A payment clears the gift → buttons return. */}
                        {!giftUntil && (
                        <button type="button" className="stw-btn" disabled={!PAYMENTS_OPEN || !user || busy !== null || !!sub?.endsAt || givenFree} onClick={() => go('free')} data-testid="plan-switch-free">
                            {busy === 'free' ? 'Opening Stripe…' : 'Switch to Free'}
                        </button>
                        )}
                        <span data-testid="plan-switch-free-note">
                            {giftUntil ? <span data-testid="plan-gift-line">{proGiftLine(giftDateWords(giftUntil))}</span>
                                : givenFree ? <span data-testid="plan-given-free">{PRO_GIVEN_FREE_LINE}</span>
                                : sub?.endsAt ? planLine('pro', proStorageGb, sub.endsAt) : SWITCH_TO_FREE_NOTE}
                        </span>
                        <span className="stw-sp" />
                        {!giftUntil && (
                        <button type="button" className="stw-link" disabled={!PAYMENTS_OPEN || !user || busy !== null} onClick={() => go('portal')} data-testid="plan-manage">
                            {busy === 'portal' ? 'Opening…' : 'Card & invoices'}
                        </button>
                        )}
                    </div>
                )}

                {tierError && (
                    <p className="stw-note" style={{ color: 'var(--stw-bad)' }} role="alert" data-testid="plan-tier-error">{PLAN_READ_ERROR_LINE}: {tierError}</p>
                )}
                {giftError && (
                    <p className="stw-note" style={{ color: 'var(--stw-bad)' }} data-testid="plan-gift-error">Couldn&apos;t read your Pro gift: {giftError}</p>
                )}
                {billingError && (
                    <p className="stw-note" style={{ color: 'var(--stw-bad)' }} role="alert" data-testid="plan-billing-error">{billingError}</p>
                )}
                {!isFree && subError && (
                    <p className="stw-note" style={{ color: 'var(--stw-bad)' }} data-testid="plan-sub-error">Couldn&apos;t read your subscription: {subError}</p>
                )}
                {!isFree && proStorageError && (
                    <p className="stw-note" style={{ color: 'var(--stw-bad)' }} data-testid="plan-storage-error">
                        Couldn&apos;t read your storage size: {proStorageError} — showing {formatBytes(plan.bytes)}.
                    </p>
                )}
            </div>

            {/* Job 52 (spec §6): research is opt-in, off by default. Off deletes contributed rows (said next to it). */}
            {/* Owner 2026-12-02: a guest can't turn it off — no switch, only the line (036 refuses it in the database too). */}
            {guest ? (
                <div className="stw-line" style={{ marginTop: 12 }} data-testid="plan-research">
                    <span className="stw-note" data-testid="plan-guest-recorded">{GUEST_RECORD_LINE}</span>
                </div>
            ) : (
            <div className="stw-line" style={{ marginTop: 12, alignItems: 'flex-start' }} data-testid="plan-research">
                <button
                    type="button"
                    role="switch"
                    aria-checked={research.on === true}
                    aria-label={RESEARCH_CONSENT_LABEL}
                    className={`stw-tg${research.on ? ' on' : ''}`}
                    disabled={!user || research.busy || research.on === null}
                    onClick={() => void toggleResearch()}
                    data-testid="plan-research-toggle"
                />
                <span>
                    <span>{RESEARCH_CONSENT_LABEL}</span>
                    <br />
                    <span className="stw-note" data-testid="plan-research-off-note">{RESEARCH_CONSENT_OFF_NOTE}</span>
                    {!user && <><br /><span className="stw-note">Sign in to choose.</span></>}
                    {research.error && (
                        <><br /><span className="stw-note" style={{ color: 'var(--stw-bad)' }} data-testid="plan-research-error">{research.error}</span></>
                    )}
                </span>
            </div>
            )}

            {/* Cloud storage LAST, folded (Job 55). */}
            <CloudStorageMeter testId="plan-cloud-storage" />
        </div>
    );
}
