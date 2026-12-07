import { getAuth, signInAnonymously } from '@react-native-firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getFirestore,
  serverTimestamp,
  setDoc,
} from '@react-native-firebase/firestore';
import { Platform } from 'react-native';

import { generateClientId } from '../domain/clientId';
import { getAppInfo, getClientId, getDeviceKey, setClientId } from '../native/deviceIdentity';

/**
 * Claiming a `client_id` from Firestore, and reporting under it afterwards.
 *
 * The identifier is eight characters, so candidates collide — see the maths in
 * `src/domain/clientId.ts`. Firestore is the arbiter: the rules in
 * `firestore.rules` allow `create` and nothing else, and `create` in Firestore
 * rules means by definition that the document does not exist yet. So a write
 * to an identifier somebody already holds arrives as an update, is refused,
 * and comes back as `permission-denied`. No transaction, no read, no round
 * trip to check first — one write either takes the identifier or tells us it
 * was gone.
 *
 * That also makes the client document immutable. Anything that changes about
 * an install — which version it is on, when it was last seen — is an append to
 * `clients/{id}/events` instead. Allowing updates on the client document would
 * mean allowing a colliding write to succeed and quietly take over somebody
 * else's identifier, which is the one thing this design cannot permit.
 */

const COLLECTION = 'clients';

/**
 * Attempts before giving up for this launch. Each one is a fresh draw from the
 * 256 device slots in the current minute, so reaching eight means either an
 * extraordinary run of bad luck or that Firestore is refusing writes for some
 * other reason — and both are better handled by stopping than by hammering.
 */
const MAX_ATTEMPTS = 8;

/**
 * How long to wait for Firestore to answer a claim.
 *
 * Firestore resolves a write when the *backend* commits it, and offline it
 * simply queues and never resolves. Without a deadline here, onboarding would
 * hang on a bad connection instead of letting the user through.
 */
const CLAIM_TIMEOUT_MS = 10_000;

export type ClientIdentity = {
  clientId: string;
  /** True only on the run that minted it — the rest of its life this is false. */
  minted: boolean;
};

export type ClientEventType = 'install' | 'update' | 'onboarding_completed';

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';
}

/**
 * Anonymous sign-in: no account, no login screen, nothing the user ever sees.
 * It exists so the rules have a `request.auth` to insist on, which is what
 * keeps the collection from being writable by anyone who learns the project
 * id.
 */
async function signIn(): Promise<boolean> {
  const auth = getAuth();
  if (auth.currentUser) {
    return true;
  }
  try {
    await signInAnonymously(auth);
    return true;
  } catch (error) {
    console.warn('[identity] Anonymous sign-in failed:', codeOf(error) || error);
    return false;
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  // The timer is cleared in `finally` rather than left to expire: a write that
  // succeeded in fifty milliseconds would otherwise hold a ten-second timer
  // open behind it, for every write the app ever makes.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, rejectRace) => {
        timer = setTimeout(
          () => rejectRace(Object.assign(new Error('timeout'), { code: 'app/timeout' })),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

type ClaimResult = 'claimed' | 'taken' | 'failed';

async function claim(clientId: string, version: string, build: string): Promise<ClaimResult> {
  try {
    await withTimeout(
      setDoc(doc(getFirestore(), COLLECTION, clientId), {
        clientId,
        createdAt: serverTimestamp(),
        platform: Platform.OS,
        firstVersion: version,
        firstBuild: build,
      }),
      CLAIM_TIMEOUT_MS,
    );
    return 'claimed';
  } catch (error) {
    if (codeOf(error) === 'firestore/permission-denied') {
      return 'taken';
    }
    console.warn('[identity] Claim of', clientId, 'failed:', codeOf(error) || error);
    return 'failed';
  }
}

/**
 * The identifier this install reports under, minting one if it has none.
 *
 * Returns null when there is nothing to be done for now — no native module
 * (Android, tests), or Firestore unreachable. Null is always safe to ignore
 * and retry on the next launch; the app has no feature that depends on it.
 *
 * Only the first successful run does any work. Afterwards the identifier is in
 * the Keychain and this is a single native call.
 */
export async function ensureClientId(at: Date = new Date()): Promise<ClientIdentity | null> {
  const existing = await getClientId();
  if (existing) {
    return { clientId: existing, minted: false };
  }

  const deviceKey = await getDeviceKey();
  if (!deviceKey) {
    return null;
  }

  if (!(await signIn())) {
    return null;
  }

  const info = await getAppInfo();
  const version = info?.version ?? 'unknown';
  const build = info?.build ?? 'unknown';

  // One timestamp for the whole loop, so the attempts differ only in their
  // device half and each is a clean draw from the same minute.
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const candidate = generateClientId({ deviceKey, at, attempt });
    const result = await claim(candidate, version, build);

    if (result === 'taken') {
      continue;
    }
    if (result === 'failed') {
      // Network, most likely. Next launch tries again from scratch.
      return null;
    }

    const stored = await setClientId(candidate);
    if (stored) {
      return { clientId: candidate, minted: true };
    }

    // Claimed in Firestore but not stored on the device. Whatever the Keychain
    // already holds wins — the alternative is an install that reports under a
    // different identifier every launch. The claimed document is left behind
    // empty; it costs nothing and nobody else can take that identifier, which
    // is the safe direction for this to fail in.
    console.warn('[identity] Claimed', candidate, 'but could not store it');
    const fallback = await getClientId();
    return fallback ? { clientId: fallback, minted: false } : null;
  }

  console.warn('[identity] No free identifier after', MAX_ATTEMPTS, 'attempts');
  return null;
}

/**
 * Appends to the install's history. Best effort: a dropped event costs a row
 * in a dashboard, never anything the user can see, so failures are logged and
 * swallowed.
 */
export async function recordEvent(clientId: string, type: ClientEventType): Promise<boolean> {
  try {
    const info = await getAppInfo();
    await withTimeout(
      addDoc(collection(getFirestore(), COLLECTION, clientId, 'events'), {
        type,
        at: serverTimestamp(),
        platform: Platform.OS,
        osVersion: String(Platform.Version),
        version: info?.version ?? 'unknown',
        build: info?.build ?? 'unknown',
      }),
      CLAIM_TIMEOUT_MS,
    );
    return true;
  } catch (error) {
    console.warn('[identity] Event', type, 'not recorded:', codeOf(error) || error);
    return false;
  }
}
