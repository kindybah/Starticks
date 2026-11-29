import { randomBytes } from 'node:crypto';

const ALNUM = 'abcdefghijkmnopqrstuvwxyz23456789';
const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function pick(alphabet: string, n: number): string {
  const bytes = randomBytes(n);
  let out = '';
  for (let i = 0; i < n; i++) out += alphabet[bytes[i]! % alphabet.length];
  return out;
}

/** URL-safe id without dashes (event URLs are /e/{slug}-{id}). */
export const newId = () => pick(ALNUM, 12);
/** Human-friendly ticket code: no 0/O/1/I confusion when read aloud at the door. */
export const newTicketCode = () => pick(CODE, 10);
