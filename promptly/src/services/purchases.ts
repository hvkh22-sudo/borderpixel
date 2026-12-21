/**
 * RevenueCat wrapper. The app never decides entitlement on its own: access is
 * derived from CustomerInfo (cached by the SDK for offline use).
 */
import { Linking, Platform } from 'react-native';
import Purchases, { CustomerInfo, LOG_LEVEL, PurchasesPackage } from 'react-native-purchases';

import { CustomerInfoLike } from '../features/monetization/entitlements';
import { config } from './config';

let configured = false;

export function purchasesAvailable(): boolean {
  return config.revenueCatApiKey.length > 0;
}

export function configurePurchases(): boolean {
  if (configured) return true;
  if (!purchasesAvailable()) return false;
  if (__DEV__) void Purchases.setLogLevel(LOG_LEVEL.WARN);
  // Anonymous RevenueCat user id: no account required.
  Purchases.configure({ apiKey: config.revenueCatApiKey });
  configured = true;
  return true;
}

export function toCustomerInfoLike(info: CustomerInfo): CustomerInfoLike {
  const active: CustomerInfoLike['entitlements']['active'] = {};
  for (const [key, e] of Object.entries(info.entitlements.active)) {
    active[key] = {
      isActive: e.isActive,
      productIdentifier: e.productIdentifier,
      expirationDate: e.expirationDate,
      willRenew: e.willRenew,
      billingIssueDetectedAt: e.billingIssueDetectedAt,
    };
  }
  return {
    entitlements: { active },
    nonSubscriptionProductIds: info.nonSubscriptionTransactions.map((t) => t.productIdentifier),
    renewingSubscriptionIds: Object.entries(info.subscriptionsByProductIdentifier ?? {})
      .filter(([, sub]) => sub.isActive && sub.willRenew)
      .map(([id]) => id),
  };
}

export async function fetchCustomerInfo(): Promise<CustomerInfoLike | null> {
  if (!configurePurchases()) return null;
  return toCustomerInfoLike(await Purchases.getCustomerInfo());
}

export function subscribeCustomerInfo(cb: (info: CustomerInfoLike) => void): () => void {
  if (!configurePurchases()) return () => {};
  const listener = (info: CustomerInfo) => cb(toCustomerInfoLike(info));
  Purchases.addCustomerInfoUpdateListener(listener);
  return () => {
    Purchases.removeCustomerInfoUpdateListener(listener);
  };
}

export interface PaywallPackages {
  monthly: PurchasesPackage | null;
  annual: PurchasesPackage | null;
  lifetime: PurchasesPackage | null;
}

export async function fetchPackages(): Promise<PaywallPackages> {
  if (!configurePurchases()) return { monthly: null, annual: null, lifetime: null };
  const offerings = await Purchases.getOfferings();
  const current = offerings.current;
  return {
    monthly: current?.monthly ?? null,
    annual: current?.annual ?? null,
    lifetime: current?.lifetime ?? null,
  };
}

export type PurchaseOutcome =
  | { status: 'purchased'; info: CustomerInfoLike }
  | { status: 'cancelled' }
  | { status: 'pending' }
  /** The device or user may not buy: in-app purchases turned off (Screen Time, device management,
   *  Play billing not allowed). Retrying cannot help until that setting changes. */
  | { status: 'not_allowed' }
  | { status: 'error'; message: string };

export async function purchase(pkg: PurchasesPackage): Promise<PurchaseOutcome> {
  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return { status: 'purchased', info: toCustomerInfoLike(customerInfo) };
  } catch (e: unknown) {
    const err = e as { userCancelled?: boolean; code?: string; message?: string };
    if (err.userCancelled || err.code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
      return { status: 'cancelled' };
    }
    if (err.code === Purchases.PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return { status: 'pending' };
    if (err.code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR) return { status: 'not_allowed' };
    return { status: 'error', message: err.message ?? 'Purchase failed' };
  }
}

export async function restore(): Promise<CustomerInfoLike | null> {
  if (!configurePurchases()) return null;
  return toCustomerInfoLike(await Purchases.restorePurchases());
}

/** Google Play's subscription list (the store's own page; the user picks the subscription there). */
export const PLAY_SUBSCRIPTIONS_URL = 'https://play.google.com/store/account/subscriptions';

/**
 * Opens the store's subscription management. iOS: StoreKit's sheet. Android: RevenueCat's
 * `showManageSubscriptions` is iOS only (it throws on Android), so the store page opens instead:
 * CustomerInfo's managementURL, else Play's subscriptions list. Throws when nothing could open.
 */
export async function openManageSubscriptions(): Promise<void> {
  if (!configurePurchases()) throw new Error('purchases not configured');
  if (Platform.OS === 'ios') {
    await Purchases.showManageSubscriptions();
    return;
  }
  const url = await Purchases.getCustomerInfo().then((i) => i.managementURL, () => null);
  await Linking.openURL(url ?? PLAY_SUBSCRIPTIONS_URL);
}

/** Anonymous RevenueCat app user id, used to authenticate AI requests. */
export async function appUserId(): Promise<string | null> {
  if (!configurePurchases()) return null;
  return Purchases.getAppUserID();
}
