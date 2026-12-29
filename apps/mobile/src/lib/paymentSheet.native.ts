import { TurboModuleRegistry, NativeModules } from 'react-native';
import type { SheetOutcome, SheetParams } from './paymentSheet';

export type { SheetOutcome, SheetParams } from './paymentSheet';

/** Apple merchant ID registered in the Apple Developer account and in Stripe (Payment methods → Apple Pay). */
export const MERCHANT_ID = 'merchant.com.starticks.app';

/**
 * True only in binaries built with @stripe/stripe-react-native. Older App Store builds receiving this JavaScript
 * as an over-the-air update (or Expo Go) don't have the native module, so checkout falls back to hosted Checkout.
 */
export function paymentSheetAvailable(): boolean {
  try {
    return !!(TurboModuleRegistry.get('StripeSdk') ?? (NativeModules as Record<string, unknown>).StripeSdk);
  } catch {
    return false;
  }
}

type StripeModule = typeof import('@stripe/stripe-react-native');
let stripeMod: StripeModule | null = null;
const stripe = (): StripeModule => (stripeMod ??= require('@stripe/stripe-react-native') as StripeModule);
let initialisedKey: string | null = null;

/** Opens the Payment Sheet for an order's PaymentIntent. Payment is confirmed by Stripe's webhook, not by this result. */
export async function presentSheet(p: SheetParams): Promise<SheetOutcome> {
  const s = stripe();
  if (initialisedKey !== p.publishableKey) {
    await s.initStripe({ publishableKey: p.publishableKey, merchantIdentifier: MERCHANT_ID, urlScheme: 'starticks' });
    initialisedKey = p.publishableKey;
  }
  const init = await s.initPaymentSheet({
    merchantDisplayName: 'Starticks',
    paymentIntentClientSecret: p.paymentIntentClientSecret,
    applePay: { merchantCountryCode: p.merchantCountry },
    googlePay: { merchantCountryCode: p.merchantCountry, currencyCode: p.currency.toUpperCase(), testEnv: p.publishableKey.startsWith('pk_test_') },
    defaultBillingDetails: { name: p.buyer.name, email: p.buyer.email },
    // Brings the buyer back after 3-D Secure / bank redirects (app/checkout/complete.tsx steps back to this screen).
    returnURL: `starticks://checkout/complete?order=${encodeURIComponent(p.orderId)}`,
    allowsDelayedPaymentMethods: false,
    style: 'alwaysLight',
    appearance: { colors: { primary: '#000000' }, primaryButton: { colors: { background: '#000000', text: '#FFFFFF' } } },
  });
  if (init.error) return { status: 'failed', message: init.error.localizedMessage ?? init.error.message };
  const r = await s.presentPaymentSheet();
  if (!r.error) return { status: 'completed' };
  if (r.error.code === s.PaymentSheetError.Canceled) return { status: 'cancelled' };
  return { status: 'failed', message: r.error.localizedMessage ?? r.error.message };
}
