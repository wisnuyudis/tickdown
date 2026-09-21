import { NativeModules, Platform } from 'react-native';

/**
 * The Keychain-backed identity, as JavaScript sees it.
 *
 * The native side (`ios/Tickdown/DRCustomMetadata.mm`) seeds the report
 * metadata at launch — session, version, environment, and the client
 * identifier if there already is one — before JavaScript runs, because a
 * threat found during startup would otherwise be reported with nothing to
 * identify it. This module covers what only JavaScript can do: mint the
 * client identifier, and add what is learnt later.
 *
 * Absent on Android and in tests, so every call degrades to a no-op.
 *
 * Only four of the five metadata slots the SDK allows are used at launch,
 * leaving one free. Going over drops keys rather than failing, so keep
 * additions to one at a time. See "Part 9. Custom Metadata" in the SDK
 * documentation.
 */

type DeviceIdentityNative = {
  getDeviceKey(): Promise<string>;
  getClientId(): Promise<string | null>;
  setClientId(clientId: string): Promise<boolean>;
  getAppInfo(): Promise<AppInfo>;
  setCustomMetadata(metadata: Record<string, string>): Promise<boolean>;
};

export type AppInfo = {
  /** CFBundleShortVersionString, e.g. "1.2.0". */
  version: string;
  /** CFBundleVersion, e.g. "48". */
  build: string;
};

const native: DeviceIdentityNative | undefined =
  Platform.OS === 'ios' ? NativeModules.DeviceIdentityBridge : undefined;

export const hasDeviceIdentityModule = Boolean(native);

/**
 * A stable key for this device, created on first use and kept in the Keychain.
 * Survives a reinstall, which is the point: it is what makes the client
 * identifier stable across one too.
 *
 * Only ever used as a seed — see `generateClientId` — and never reported.
 * Returns null where the module is unavailable.
 */
export async function getDeviceKey(): Promise<string | null> {
  if (!native) {
    return null;
  }
  try {
    return await native.getDeviceKey();
  } catch {
    return null;
  }
}

/**
 * The identifier this install reports under, or null on a device that has not
 * onboarded yet. Null is the normal first-run answer, not a failure.
 */
export async function getClientId(): Promise<string | null> {
  if (!native) {
    return null;
  }
  try {
    return (await native.getClientId()) ?? null;
  } catch {
    return null;
  }
}

/**
 * Stores the identifier for good and puts it in the report metadata.
 *
 * Resolves false if the Keychain write failed, and if the native side refused
 * because a different identifier is already in use — the caller should re-read
 * `getClientId` and defer to it either way, rather than retry.
 */
export async function setClientId(clientId: string): Promise<boolean> {
  if (!native) {
    return false;
  }
  try {
    return await native.setClientId(clientId);
  } catch {
    return false;
  }
}

/**
 * The version and build actually installed, which is what decides whether an
 * onboarding run is an install or an update.
 *
 * Returns null where the module is unavailable; `package.json` is not a
 * substitute, because its version and the shipped one drift apart.
 */
export async function getAppInfo(): Promise<AppInfo | null> {
  if (!native) {
    return null;
  }
  try {
    return await native.getAppInfo();
  } catch {
    return null;
  }
}

/**
 * Merges `metadata` into what the next report will carry, leaving the keys
 * already stored alone. Resolves false if the write did not land.
 *
 * Values must be strings, at most 512 bytes each; keys at most 64 bytes. The
 * SDK drops anything else silently, so the native side drops it first and logs
 * what went.
 *
 * Send pseudonymous identifiers only — a hashed account id rather than an email
 * address. The report leaves the device, and what it carries is what a support
 * or operations team will read.
 */
export async function setCustomMetadata(metadata: Record<string, string>): Promise<boolean> {
  if (!native) {
    return false;
  }
  try {
    return await native.setCustomMetadata(metadata);
  } catch {
    // Metadata is best-effort: the app carries on without it.
    return false;
  }
}
