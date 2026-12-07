import AsyncStorage from '@react-native-async-storage/async-storage';

import { getAppInfo } from '../native/deviceIdentity';
import { ensureClientId, recordEvent } from './identity';

/**
 * Whether onboarding has anything to say this launch, and what to do when the
 * user finishes it.
 *
 * Two stores, two lifetimes, and the difference is the point:
 *
 *   the identifier    Keychain, survives uninstall
 *   onboarding seen   AsyncStorage, does not
 *
 * So a reinstall shows onboarding again while keeping the identifier it had
 * before. That is what makes `clients/{id}` a device rather than an install,
 * and the `install` events underneath it are how you tell that the same device
 * came back. If you ever want the other behaviour — a new identifier per
 * install — move the identifier out of the Keychain, not the flag into it.
 */

const STORAGE_KEY = 'tickdown/onboarding/v1';

export type OnboardingReason = 'install' | 'update';

type OnboardingRecord = {
  /** The app version whose onboarding was last completed. */
  version: string;
  build: string;
  completedAt: string;
};

async function readRecord(): Promise<OnboardingRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<OnboardingRecord>;
    return typeof parsed.version === 'string' ? (parsed as OnboardingRecord) : null;
  } catch {
    // Unreadable is treated as absent: showing onboarding once too often is a
    // much smaller problem than never showing it.
    return null;
  }
}

/**
 * Null when there is nothing to show — which is every launch but the first
 * after an install or an update.
 *
 * Returns null rather than 'install' when the app version cannot be read at
 * all, because that only happens where the native module is missing (Android,
 * tests) and guessing there would show onboarding on every single launch.
 */
export async function pendingOnboarding(): Promise<OnboardingReason | null> {
  const info = await getAppInfo();
  if (!info) {
    return null;
  }

  const record = await readRecord();
  if (!record) {
    return 'install';
  }
  return record.version === info.version && record.build === info.build ? null : 'update';
}

/**
 * Call when the user reaches the end of onboarding.
 *
 * Order matters. The flag is written last, and only if it was written at all
 * does onboarding stop appearing — so an install that could not reach
 * Firestore sees onboarding again next launch and gets another go at claiming
 * an identifier. Showing one extra screen is the right price for not losing
 * the install from analytics altogether.
 */
export async function completeOnboarding(reason: OnboardingReason): Promise<string | null> {
  const identity = await ensureClientId();
  if (!identity) {
    return null;
  }

  await recordEvent(identity.clientId, reason);
  await recordEvent(identity.clientId, 'onboarding_completed');

  const info = await getAppInfo();
  try {
    const record: OnboardingRecord = {
      version: info?.version ?? 'unknown',
      build: info?.build ?? 'unknown',
      completedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Same trade as above: onboarding shows again, nothing breaks.
  }

  return identity.clientId;
}

/** Test-only, and for a debug menu. */
export async function resetOnboarding(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}
