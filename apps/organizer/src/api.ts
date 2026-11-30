import { createClient } from '@starticks/client';

export const api = createClient({ tokenKey: 'starticks.organizer.token' });

export const CUSTOMER_URL = (import.meta.env.VITE_CUSTOMER_URL ?? 'http://localhost:5173').replace(/\/$/, '');

/** Fired when the API says the signed-in user is no longer a member of the organization they're acting for. */
export const NOT_MEMBER_EVENT = 'starticks:org-not-member';

/*
 * The shared client has no hook for 403s, so watch organizer responses here: a 403 with `issues.org === 'not_member'`
 * means the user was removed from (or left) the team they're acting for. The org context listens for this and sends
 * them back to the organization picker.
 */
if (typeof window !== 'undefined' && !(window as { __stOrgWatch?: boolean }).__stOrgWatch) {
  (window as { __stOrgWatch?: boolean }).__stOrgWatch = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await original(input, init);
    if (res.status === 403) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (/\/api\/organizer(\/|$|\?)/.test(url)) {
        res
          .clone()
          .json()
          .then((d) => d?.issues?.org === 'not_member' && window.dispatchEvent(new CustomEvent(NOT_MEMBER_EVENT)))
          .catch(() => undefined);
      }
    }
    return res;
  };
}
