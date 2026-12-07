/* eslint-disable no-bitwise -- Packing thirty bits into six base-32 characters
   is the whole job of this file; every mask and shift below is deliberate. */
/**
 * The identifier an install reports under: `CD` + six characters, eight in all.
 *
 *   CD3F8K2Q
 *
 * Derived, not random. Two inputs go in — the minute the identifier was asked
 * for, and a key that is stable for the device — and the same two inputs always
 * give the same identifier back. That is what makes it reproducible when a
 * report and a Firestore document have to be lined up by hand later.
 *
 * Eight characters is a short identifier, short enough to read down a phone
 * line, and short identifiers collide. Six payload characters is thirty bits,
 * around a billion values, and the birthday bound puts an even chance of some
 * collision at roughly forty thousand installs. So this module does not
 * promise uniqueness: it promises a different candidate for every `attempt`,
 * and the caller — see `ensureClientId` — claims one against Firestore and asks
 * for the next candidate when the claim is refused. Generation is a guess;
 * the database decides.
 *
 * No dependencies, no clock of its own, no storage: everything is a parameter,
 * so the whole thing is testable and the same code could run on a server.
 */

/**
 * Crockford's base 32: the digits, then the letters without I, L, O and U.
 * I and L read as 1, O reads as 0, and U is dropped because dropping it keeps
 * accidental obscenities out of generated identifiers. Support staff read
 * these out loud, which is the entire reason for not using plain base 32.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const CLIENT_ID_PREFIX = 'CD';

/** Six characters at five bits each. */
const PAYLOAD_CHARS = 6;
const PAYLOAD_BITS = PAYLOAD_CHARS * 5;
const PAYLOAD_SPACE = 2 ** PAYLOAD_BITS;
const PAYLOAD_MASK = PAYLOAD_SPACE - 1;

/** Twenty-two bits of minutes, eight bits of device. */
const TIME_BITS = 22;
const TIME_SPAN = 2 ** TIME_BITS;
const DEVICE_BITS = PAYLOAD_BITS - TIME_BITS;
const DEVICE_MASK = 2 ** DEVICE_BITS - 1;

/**
 * 2025-01-01T00:00:00Z. Counting minutes from here rather than from 1970 is
 * what makes the clock fit in twenty-two bits: 4,194,304 minutes is just under
 * eight years, so the counter wraps in late 2032. A wrap is not a failure —
 * identifiers issued then simply reuse minute values from 2025, and the
 * collision check that already guards every other case guards that one too.
 */
const EPOCH_MS = Date.UTC(2025, 0, 1);

const MINUTE_MS = 60_000;

/**
 * Odd, so multiplying by it modulo 2^30 is a bijection — it reorders the space
 * without ever mapping two values onto one. Small enough that the product of
 * it and any thirty-bit value stays under 2^53 and so stays exact in a double.
 */
const SCRAMBLE = 2_654_437;

/**
 * Reorders the thirty-bit space so that consecutive minutes do not produce
 * consecutive-looking identifiers.
 *
 * Both steps are bijections, and a bijection cannot introduce a collision that
 * was not already there: the identifiers this produces are exactly as unique
 * as the values fed in, just no longer in any visible order. Without it every
 * install from a given week would share its first three characters, which
 * looks like a bug to anyone reading a list of them and hands a guesser the
 * rest of the space for free.
 */
function scramble(value: number): number {
  let x = (value & PAYLOAD_MASK) * SCRAMBLE % PAYLOAD_SPACE;
  x ^= x >>> 15;
  return x & PAYLOAD_MASK;
}

/**
 * FNV-1a, 32 bits. Not a security hash and not used as one — it is here to
 * spread a device key evenly over eight bits, and it is written out rather
 * than imported so this file keeps its no-dependency property.
 */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function encode(value: number): string {
  let out = '';
  for (let shift = PAYLOAD_BITS - 5; shift >= 0; shift -= 5) {
    out += ALPHABET[(value >>> shift) & 31];
  }
  return out;
}

export type ClientIdInput = {
  /**
   * Anything stable for this device and unlikely to match another's — the
   * Keychain key the native side holds is what the app passes. Only its hash
   * is used, and only eight bits of that, so nothing about the key itself can
   * be read back out of the identifier.
   */
  deviceKey: string;
  /** When the identifier is being minted. Defaults to now. */
  at?: Date;
  /** 0 for the first candidate, then 1, 2, … after each refused claim. */
  attempt?: number;
};

/**
 * Builds one candidate identifier.
 *
 * The minute goes in the high bits and the device in the low ones, before
 * scrambling — so two installs collide only when they fall in the same minute
 * *and* their device keys hash to the same eight bits, which is one chance in
 * 256 among installs that already share a minute. Rare, not impossible, which
 * is why `attempt` exists: it feeds the device half, so every attempt is a
 * fresh draw from those 256 without touching the minute.
 */
export function generateClientId({ deviceKey, at = new Date(), attempt = 0 }: ClientIdInput): string {
  const elapsed = Math.floor((at.getTime() - EPOCH_MS) / MINUTE_MS);
  // Modulo twice: a device whose clock is set before 2025 gives a negative
  // count, and a negative index would otherwise fall off the alphabet.
  const minutes = ((elapsed % TIME_SPAN) + TIME_SPAN) % TIME_SPAN;
  const device = fnv1a(`${deviceKey}#${attempt}`) & DEVICE_MASK;

  return CLIENT_ID_PREFIX + encode(scramble(minutes * 2 ** DEVICE_BITS + device));
}

const CLIENT_ID_PATTERN = new RegExp(`^${CLIENT_ID_PREFIX}[${ALPHABET}]{${PAYLOAD_CHARS}}$`);

export function isClientId(value: string): boolean {
  return CLIENT_ID_PATTERN.test(value);
}

/**
 * Repairs an identifier someone typed in, for a support form or a debug menu.
 *
 * Crockford's substitutions: I and L were read as 1, O was read as 0. Returns
 * null when what is left is still not an identifier, so a caller can tell
 * "corrected" from "give up".
 */
export function normalizeClientId(value: string): string | null {
  const cleaned = value
    .trim()
    .toUpperCase()
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  return isClientId(cleaned) ? cleaned : null;
}
