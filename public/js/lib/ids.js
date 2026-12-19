// Random QR tokens and the text format stored inside each QR code: "<PREFIX>-<TOKEN>".
// The token is random (no name, phone or id inside), so a leaked picture of a QR reveals nothing.

// 30 symbols, no I L O U 0 1 (look-alikes). 12 symbols ~ 58 bits.
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/** `rng(n)` must return n random bytes (a Uint8Array); defaults to the Web Crypto generator. */
export function randomToken(len = 12, rng = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  const limit = 256 - (256 % ALPHABET.length); // rejection sampling: no modulo bias
  let out = '';
  while (out.length < len) {
    for (const b of rng(len * 2)) {
      if (b < limit && out.length < len) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

export const makeQrPayload = (prefix, token) => `${prefix}-${token}`;

/** Returns the token when `text` is one of our QR payloads, otherwise null. */
export function parseQrPayload(text, prefix) {
  const t = String(text ?? '').trim().toUpperCase();
  const head = `${String(prefix).toUpperCase()}-`;
  if (!t.startsWith(head)) return null;
  const token = t.slice(head.length);
  return /^[A-Z0-9]{8,24}$/.test(token) ? token : null;
}
