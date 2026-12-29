/**
 * Native Stripe Payment Sheet (Apple Pay / Google Pay / card). This file is the fallback for platforms without the
 * native module (web): the sheet is unavailable and checkout uses Stripe-hosted Checkout. See paymentSheet.native.ts.
 */
export type SheetOutcome = { status: 'completed' } | { status: 'cancelled' } | { status: 'failed'; message: string };

export interface SheetParams {
  orderId: string;
  publishableKey: string;
  paymentIntentClientSecret: string;
  merchantCountry: string;
  currency: string;
  buyer: { name: string; email: string };
}

export function paymentSheetAvailable(): boolean {
  return false;
}

export async function presentSheet(_p: SheetParams): Promise<SheetOutcome> {
  return { status: 'failed', message: 'unavailable' };
}
