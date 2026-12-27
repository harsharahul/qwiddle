const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export const secret = () => hex(random(24));

// Every character is equally likely: bytes past the last full block are redrawn.
export function code(length) {
  const top = 256 - (256 % ALPHABET.length);
  let out = '';
  while (out.length < length) for (const b of random(length)) if (b < top && out.length < length) out += ALPHABET[b % ALPHABET.length];
  return out;
}

// Shortens a hex digest to readable characters.
export function toCode(digest, length) {
  let n = BigInt('0x' + digest);
  let out = '';
  for (let i = 0; i < length; i++) { out += ALPHABET[Number(n % 31n)]; n /= 31n; }
  return out;
}

export async function hash(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)))));
}
