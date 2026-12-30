import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { PurchasesPackage } from 'react-native-purchases';

import { decorative } from '../components/a11y';
import { Button } from '../components/Button';
import { IconButton } from '../components/IconButton';
import { ModalStatusBar } from '../components/ModalStatusBar';
import { Text } from '../components/Text';
import { LIMITS, annualSavingsPercent, deriveAccess, paywallPlan } from '../features/monetization/entitlements';
import { announce, useAnnounce } from '../hooks/useAnnounce';
import { t, type TKey } from '../localization/i18n';
import { aiAvailable } from '../services/ai';
import { track, type PaywallTrigger } from '../services/analytics';
import { config } from '../services/config';
import { support } from '../services/deviceSupport';
import { logDiagnostic } from '../services/diagnosticsLog';
import { fetchPackages, purchase, restore, type PaywallPackages } from '../services/purchases';
import { useAccess } from '../state/access';
import { useTheme } from '../theme/ThemeProvider';
import { radius, readable, spacing } from '../theme/tokens';
import { useReadableGutter } from '../theme/useReadableGutter';
import { recognizerSettled, useRecheckUntil } from '../hooks/useRecheckUntil';

type PlanKey = 'monthly' | 'annual' | 'lifetime';

// F7: Voice Follow is the only Pro feature, so no caption trigger opens the paywall any more. An old
// `captionStyle` / `captionWordHighlight` link is tracked and shown as a general visit.
const KNOWN_TRIGGERS = ['voiceFollow', 'firstExport'] as const;
const isKnownTrigger = (v: string | undefined): v is (typeof KNOWN_TRIGGERS)[number] => (KNOWN_TRIGGERS as readonly (string | undefined)[]).includes(v);

// B86: above this text scale (same threshold as the sheets' large-text detents) or below this window
// height (a phone in landscape), a pinned purchase area would cover about half the screen, so it
// scrolls with the plans instead, right after them.
const INLINE_PURCHASE_FONT_SCALE = 1.3;
const INLINE_PURCHASE_MAX_HEIGHT = 500;

/** Re-read while the screen is open: the recognizer can report unavailable for a while (useRecheckUntil). */
const voiceFollowSettled = () => recognizerSettled(support.voiceFollow());

export default function Paywall() {
  useRecheckUntil(voiceFollowSettled);
  const { trigger } = useLocalSearchParams<{ trigger?: string }>();
  const { colors } = useTheme();
  const { fontScale, height } = useWindowDimensions();
  const gutter = useReadableGutter();
  const inlinePurchase = fontScale > INLINE_PURCHASE_FONT_SCALE || height < INLINE_PURCHASE_MAX_HEIGHT;
  const access = useAccess((s) => s.access);
  const accessLoaded = useAccess((s) => s.loaded);
  const plan = paywallPlan(access);
  const [packages, setPackages] = useState<PaywallPackages | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [preferred, setSelected] = useState<PlanKey>(plan.showSubscriptions ? 'annual' : 'lifetime');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useAnnounce(message);
  // AI allowances are only advertised in builds where the AI service works (no promise we can't keep).
  const aiOn = aiAvailable();
  const voiceFollowOk = support.voiceFollow().ok;
  // F5: nothing Pro unlocks works on this device (no Voice Follow, AI off), so nothing is sold here: no
  // plans, no purchase button, no paywall events. This route can still be opened by a deep link.
  // Restore stays, for a purchase made elsewhere.
  const sells = voiceFollowOk || aiOn;
  const viewedRef = useRef(false);
  // B97: a close without a purchase or a restore that found Pro is reported once, on unmount.
  const trackedTrigger: PaywallTrigger = isKnownTrigger(trigger) ? trigger : 'general';
  const triggerRef = useRef(trackedTrigger);
  // Set once Pro reached this paywall (purchase, restore, or Pro that arrived later): see finishWithPro.
  const gotProRef = useRef(false);
  // Whether the user already had Pro when access first became known on this screen (a subscriber
  // looking at Lifetime): only a change to Pro after that closes the paywall. null until loaded.
  const proBaselineRef = useRef<boolean | null>(accessLoaded ? access.isPro : null);
  // The plan of this visit's last purchase that did not end in a cancel (still running, pending or
  // error): the only plan a later Pro can be credited to.
  const attemptRef = useRef<PlanKey | null>(null);
  // The user can leave (Close, swipe-down, Android Back) while a purchase or restore is running.
  // router.back() is global, so after that it would pop the screen now on top: skip it then.
  const mountedRef = useRef(true);
  // Set while buy() or doRestore() awaits the store. A close during that call is only a dismissal if
  // the call then ends without Pro, so paywall_dismissed waits for its result (settleInFlight).
  const inFlightRef = useRef(false);
  const dismissedRef = useRef(false);
  const trackDismissed = () => {
    // Pro may have arrived through the customer-info listener while the call was running. Only Pro
    // that arrived during this visit counts: a subscriber who opened it for Lifetime and leaves without
    // it dismissed it. A baseline still unknown (null) is taken as the user's existing state, as the
    // late-Pro effect below does once access loads.
    const proArrived = useAccess.getState().access.isPro && proBaselineRef.current === false;
    if (!viewedRef.current || gotProRef.current || dismissedRef.current || proArrived) return;
    dismissedRef.current = true;
    track({ name: 'paywall_dismissed', trigger: triggerRef.current });
  };
  /** The running purchase or restore is done (its result already handled): report a close made during it. */
  const settleInFlight = () => {
    inFlightRef.current = false;
    if (!mountedRef.current) trackDismissed();
  };
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (!inFlightRef.current) trackDismissed();
    };
  }, []);

  const fetchOffering = () =>
    fetchPackages()
      .then((p) => {
        setPackages(p);
        if (!p.monthly && !p.annual && !p.lifetime) setLoadFailed(true);
      })
      .catch((e: unknown) => {
        logDiagnostic('purchase', 'offerings_failed', e);
        setLoadFailed(true);
      });
  const retryLoad = () => {
    setLoadFailed(false);
    setPackages(null);
    void fetchOffering();
  };
  useEffect(() => {
    triggerRef.current = trackedTrigger;
    if (!sells) return;
    viewedRef.current = true;
    track({ name: 'paywall_viewed', trigger: trackedTrigger });
    void fetchOffering();
  }, [trackedTrigger, sells]);

  const options: { key: PlanKey; pkg: PurchasesPackage | null; label: string; price: string; detail?: string; badge?: string }[] = [];
  if (sells && packages && plan.showSubscriptions) {
    if (packages.annual) {
      // Both figures come from the store's own prices, never from numbers in the app.
      const save = annualSavingsPercent(packages.monthly?.product.price, packages.annual.product.price);
      const perMonth = packages.annual.product.pricePerMonthString;
      options.push({
        key: 'annual',
        pkg: packages.annual,
        label: t('paywall.annual'),
        price: t('paywall.perYear', { price: packages.annual.product.priceString }),
        detail: perMonth ? t('paywall.annualPerMonth', { price: perMonth }) : undefined,
        // "Best value" only when there is no monthly plan to compare against: with one, a null saving
        // means yearly saves under 5% or costs more, and no badge is shown.
        badge: save != null ? t('paywall.annualSavePercent', { n: save }) : packages.monthly ? undefined : t('paywall.annualSave'),
      });
    }
    if (packages.monthly) options.push({ key: 'monthly', pkg: packages.monthly, label: t('paywall.monthly'), price: t('paywall.perMonth', { price: packages.monthly.product.priceString }) });
  }
  if (sells && packages?.lifetime && plan.showLifetime)
    options.push({ key: 'lifetime', pkg: packages.lifetime, label: t('paywall.lifetime'), price: t('paywall.once', { price: packages.lifetime.product.priceString }) });
  // Packages loaded but none of them is a plan this user can buy (a subscriber whose offering has no
  // Lifetime package): say purchases are unavailable and offer Retry, as for an empty offering.
  const nothingToOffer = !!packages && options.length === 0 && (plan.showSubscriptions || plan.showLifetime);
  const unavailable = sells && (loadFailed || nothingToOffer);
  // The text below is a live region for TalkBack; VoiceOver hears it through this. null while Retry
  // reloads (the text unmounts), so a repeat failure is announced again.
  useAnnounce(unavailable ? t('paywall.unavailable') : null);
  // The cancel-the-subscription warning is about buying Lifetime: only while Lifetime is offered.
  const showNotice = !!plan.noticeKey && (plan.noticeKey !== 'paywall.notice.cancelSubAfterLifetime' || options.some((o) => o.key === 'lifetime'));
  // The offering may lack the preferred plan: fall back to the first available one so Subscribe always works.
  const selected: PlanKey = options.some((o) => o.key === preferred) ? preferred : (options[0]?.key ?? preferred);

  // Guideline 3.1.2: the selected plan's price, period and renewal terms right by the purchase button.
  const chosen = options.find((o) => o.key === selected);
  const legal = !chosen
    ? t('paywall.legal')
    : chosen.key === 'lifetime'
      ? t('paywall.legalLifetime', { price: chosen.pkg?.product.priceString ?? chosen.price })
      : t(Platform.OS === 'ios' ? 'paywall.legalSubIos' : 'paywall.legalSubAndroid', { price: chosen.price });

  /**
   * Pro reached this paywall: records it once (no paywall_dismissed, the Pro activation grace) and
   * closes the screen. The caller tracks its own event. False when it was already handled, so a
   * purchase and the customer-info listener reporting the same Pro cannot close or count it twice.
   * `announcement` is spoken because the screen closes before a message on it could be read
   * (TalkBack has no live region left).
   */
  const finishWithPro = (announcement?: string): boolean => {
    if (gotProRef.current) return false;
    gotProRef.current = true;
    if (useAccess.getState().access.isPro) useAccess.getState().markProGranted();
    setMessage(null);
    if (mountedRef.current) {
      if (announcement) announce(announcement, 'all');
      router.back();
    }
    return true;
  };

  // Pro that arrives later through the customer-info listener (useBootstrap): an Ask to Buy or pending
  // payment approved, a charge whose receipt reached RevenueCat late, Pro bought on another device.
  // Without this the paywall stays open with a stale "pending" / "couldn't be completed" message over
  // plans that now only offer Lifetime. Waits while a purchase or restore runs: that call handles its
  // own result, and this runs once it is done if nothing did.
  useEffect(() => {
    if (!accessLoaded) return;
    if (proBaselineRef.current === null) {
      proBaselineRef.current = access.isPro;
      return;
    }
    if (!access.isPro || proBaselineRef.current || busy) return;
    const attempt = attemptRef.current;
    // Credited only to this visit's attempt, and only when the Pro that arrived is that kind of plan.
    const product = attempt && (attempt === 'lifetime') === (access.source === 'lifetime') ? attempt : null;
    if (finishWithPro(t('paywall.proActive')) && product) track({ name: 'purchase_completed', product });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to Pro arriving; the rest is read then.
  }, [accessLoaded, access.isPro, busy]);

  const buy = async () => {
    const pkg = options.find((o) => o.key === selected)?.pkg;
    if (!pkg) return;
    setBusy(true);
    setMessage(null);
    track({ name: 'purchase_started', product: selected });
    attemptRef.current = selected;
    inFlightRef.current = true;
    try {
      const res = await purchase(pkg);
      setBusy(false);
      if (res.status !== 'purchased') track({ name: 'purchase_failed', product: selected, reason: res.status });
      // A cancelled or device-refused attempt bought nothing: Pro arriving later is not its purchase.
      if (res.status === 'cancelled' || res.status === 'not_allowed') attemptRef.current = null;
      if (res.status === 'purchased') {
        useAccess.getState().setAccess(deriveAccess(res.info));
        // false: the customer-info listener delivered this Pro first and the effect below handled it.
        if (finishWithPro()) track({ name: 'purchase_completed', product: selected });
      } else if (res.status === 'pending') setMessage(t('paywall.pending'));
      else if (res.status === 'not_allowed') {
        // A device setting, not a store failure: "try again" alone could never work.
        logDiagnostic('purchase', 'purchase_not_allowed');
        setMessage(t('paywall.notAllowed'));
      } else if (res.status === 'error') {
        // Local log only (no crash reporter). A cancelled purchase is the user's choice, not a failure.
        logDiagnostic('purchase', 'purchase_failed', res.message);
        setMessage(t('paywall.failed'));
      }
    } finally {
      settleInFlight();
    }
  };

  const doRestore = async () => {
    setBusy(true);
    // Cleared first so the same result twice (offline again, still nothing) is announced again.
    setMessage(null);
    inFlightRef.current = true;
    try {
      const info = await restore();
      // null: purchases are not set up in this build or on this device. "Nothing found" would mislead.
      if (!info) {
        setMessage(t('paywall.restoreUnavailable'));
        return;
      }
      const a = deriveAccess(info);
      useAccess.getState().setAccess(a);
      track({ name: 'purchase_restored', found: a.isPro });
      if (a.isPro) {
        // Pro is back: this paywall would only sell what the user owns.
        finishWithPro(t('paywall.restored'));
        return;
      }
      setMessage(t('paywall.nothingToRestore'));
    } catch (e) {
      logDiagnostic('purchase', 'restore_failed', e);
      setMessage(t('paywall.restoreUnavailable'));
    } finally {
      setBusy(false);
      settleInFlight();
    }
  };

  const triggerKey = isKnownTrigger(trigger) ? (`paywall.trigger.${trigger}` as TKey) : null;
  // Only benefits that work here: Voice Follow needs a capable device. Caption styles, word
  // highlighting and every display or recording option are free (F7), so none is advertised.
  const benefits: string[] = [
    ...(voiceFollowOk ? [t('paywall.benefit1')] : []),
    ...(aiOn ? [selected === 'lifetime' ? t('paywall.benefitLifetimeAi', { n: LIMITS.lifetimeAiCreditGrant }) : t('paywall.benefit3')] : []),
  ];

  // Guideline 3.1.2: the purchase button, the selected plan's terms and the legal links stay together,
  // pinned below the plans or (B86, large text and landscape) at the end of the scroll view.
  const purchaseArea = (
    <View style={inlinePurchase ? styles.purchaseInline : [styles.footer, { borderTopColor: colors.border }]}>
      {sells ? (
        <Button
          testID="paywall-subscribe"
          // Says what the tap does (App Review and Play police vague purchase buttons).
          label={!chosen ? t('paywall.subscribe') : chosen.key === 'lifetime' ? t('paywall.buyLifetime') : t('paywall.subscribeNow')}
          size="lg" onPress={buy} loading={busy} disabled={options.length === 0} />
      ) : null}
      <Button testID="paywall-restore" label={t('paywall.restore')} variant="ghost" onPress={doRestore} disabled={busy} />
      {sells ? (
        <Text testID="paywall-legal" variant="caption" muted center>
          {legal}
        </Text>
      ) : null}
      <View testID="paywall-links" style={styles.links}>
        {config.termsUrl ? <Button testID="paywall-terms" label={t('paywall.terms')} variant="ghost" onPress={() => Linking.openURL(config.termsUrl)} /> : null}
        {config.privacyUrl ? <Button testID="paywall-privacy" label={t('paywall.privacy')} variant="ghost" onPress={() => Linking.openURL(config.privacyUrl)} /> : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>
      <ModalStatusBar />
      <View style={styles.close}>
        <IconButton testID="paywall-close" icon="close" label={t('common.close')} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: spacing.xl + gutter }]}>
        <Text testID="paywall-title" variant="display" accessibilityRole="header">
          {t('paywall.title')}
        </Text>
        {sells ? <Text muted>{triggerKey ? t(triggerKey) : t('paywall.subtitle')}</Text> : null}
        <View style={styles.benefits}>
          {benefits.map((b) => (
            <View key={b} style={styles.benefit}>
              <Ionicons {...decorative} name="checkmark-circle" size={22} color={colors.primary} style={styles.benefitIcon} />
              <Text variant="callout" style={styles.flex}>
                {b}
              </Text>
            </View>
          ))}
        </View>

        {!sells ? (
          <Text testID="paywall-no-benefits" variant="callout" color={colors.warning}>
            {t('paywall.noBenefitsHere')}
          </Text>
        ) : null}

        {sells && showNotice ? (
          <Text variant="callout" color={colors.warning}>
            {t(plan.noticeKey as TKey)}
          </Text>
        ) : null}

        {sells && !packages && !loadFailed ? <ActivityIndicator color={colors.primary} accessibilityLabel={t('common.loading')} /> : null}
        {unavailable ? (
          <>
            <Text testID="paywall-unavailable" muted center accessibilityLiveRegion="polite">
              {t('paywall.unavailable')}
            </Text>
            {/* Offline when it opened: try again here instead of closing and reopening. */}
            <Button testID="paywall-retry" label={t('common.retry')} variant="secondary" onPress={retryLoad} />
          </>
        ) : null}

        <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={t('a11y.plans')}>
          {options.map((o) => {
            const sel = o.key === selected;
            return (
              <Pressable
                key={o.key}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
                accessibilityLabel={[o.label, o.price, o.detail, o.badge].filter(Boolean).join(', ')}
                onPress={() => setSelected(o.key)}
                style={[styles.option, { borderColor: sel ? colors.primary : colors.border, backgroundColor: colors.surface }]}
              >
                <Ionicons {...decorative} name={sel ? 'radio-button-on' : 'radio-button-off'} size={22} color={sel ? colors.primary : colors.textMuted} />
                <View style={styles.flex}>
                  <Text variant="headline">{o.label}</Text>
                  <Text variant="callout" muted>
                    {o.price}
                  </Text>
                  {o.detail ? (
                    <Text variant="caption" muted>
                      {o.detail}
                    </Text>
                  ) : null}
                </View>
                {o.badge ? (
                  <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                    <Text variant="overline" color="#fff">
                      {o.badge}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
        {sells && selected === 'lifetime' ? (
          <Text variant="caption" muted>
            {aiOn ? t('paywall.lifetimeNote', { n: LIMITS.lifetimeAiCreditGrant }) : t('paywall.lifetimeNoteNoAi')}
          </Text>
        ) : null}
        {message ? (
          <Text testID="paywall-message" center accessibilityLiveRegion="polite">
            {message}
          </Text>
        ) : null}
        {inlinePurchase ? purchaseArea : null}
      </ScrollView>
      {inlinePurchase ? null : purchaseArea}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  close: { alignItems: 'flex-end', paddingHorizontal: spacing.sm },
  content: { padding: spacing.xl, gap: spacing.lg },
  benefits: { gap: spacing.md },
  // Top-aligned: at large text sizes a benefit wraps and a centered check drifts to the middle.
  benefit: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  benefitIcon: { marginTop: 1 },
  options: { gap: spacing.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm },
  // Hairline marks where the plans scroll under the pinned purchase area (normal text, portrait).
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.md, gap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, ...readable },
  // Long labels (French: 'Conditions d’utilisation', 'Politique de confidentialité') do not fit side by
  // side on a 360 dp phone: wrap onto a second centered line instead of running off both edges.
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: spacing.xs },
  // Inside the scroll view: the content's own padding and width apply, and nothing scrolls under it.
  purchaseInline: { gap: spacing.xs, paddingTop: spacing.sm },
});
