import * as WebBrowser from 'expo-web-browser';
import type { OrderWithEvent } from '@starticks/shared';
import { api } from './api';

/**
 * Stripe Checkout return pages. The API fills in {ORDER_ID}; with app=1 the web page bounces straight back
 * into the app (starticks://checkout/complete?order=…), which closes the in-app browser.
 */
export const SUCCESS_URL = 'https://starticks.com/checkout/complete?order={ORDER_ID}&app=1';
export const CANCEL_URL = 'https://starticks.com/checkout/cancelled?order={ORDER_ID}&app=1';
export const RETURN_URL = 'starticks://checkout';

export type PayOutcome = { status: 'paid'; order: OrderWithEvent } | { status: 'pending' | 'expired' | 'cancelled'; order?: OrderWithEvent };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const closeBrowser = () => {
  try {
    WebBrowser.dismissAuthSession();
  } catch {
    /* not open */
  }
};
const outcome = (o: OrderWithEvent): PayOutcome =>
  o.status === 'paid' ? { status: 'paid', order: o } : { status: o.status === 'pending' ? 'pending' : o.status === 'expired' ? 'expired' : 'cancelled', order: o };

/**
 * Opens Stripe Checkout in a secure in-app browser and resolves once the order is settled.
 * The order is polled while the browser is open (the webhook, not the redirect, is what confirms payment),
 * so a successful payment is picked up even if the redirect back to the app never happens.
 * Closing the browser or tapping "Cancel" on Stripe releases the held seats.
 */
export async function payOrder(o: OrderWithEvent): Promise<PayOutcome> {
  if (!o.checkoutUrl) return outcome(await api.order(o.id));
  let settled: OrderWithEvent | undefined;
  let open = true;
  const poll = (async () => {
    while (open) {
      await sleep(2500);
      if (!open) return;
      const x = await api.order(o.id).catch(() => undefined);
      if (x && x.status !== 'pending') {
        settled = x;
        open = false;
        closeBrowser();
      }
    }
  })();

  let result: WebBrowser.WebBrowserAuthSessionResult;
  try {
    result = await WebBrowser.openAuthSessionAsync(o.checkoutUrl, RETURN_URL);
  } catch {
    result = { type: 'dismiss' } as WebBrowser.WebBrowserAuthSessionResult;
  }
  open = false;
  void poll;
  if (settled) return outcome(settled);

  const returnedUrl = result.type === 'success' ? result.url : '';
  const userCancelled = /\/cancel/.test(returnedUrl);
  if (!userCancelled) {
    // Back from the success page, or the sheet was closed: the webhook can lag the redirect by a few seconds.
    const deadline = Date.now() + (result.type === 'success' ? 20_000 : 5_000);
    while (Date.now() < deadline) {
      const x = await api.order(o.id).catch(() => undefined);
      if (x && x.status !== 'pending') return outcome(x);
      await sleep(1500);
    }
    // Stripe said it succeeded but we haven't heard yet: keep it pending (never cancel a possibly-paid order).
    if (result.type === 'success') return { status: 'pending' };
  }
  await api.cancelOrder(o.id).catch(() => undefined);
  // Cancelling can race a payment that just went through; the API keeps paid orders paid.
  const x = await api.order(o.id).catch(() => undefined);
  return x ? (x.status === 'paid' ? outcome(x) : { status: 'cancelled', order: x }) : { status: 'cancelled' };
}
