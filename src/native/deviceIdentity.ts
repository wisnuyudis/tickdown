import { NativeModules, Platform } from 'react-native';

/**
 * Adds identifiers to the metadata AppSealing attaches to its threat reports.
 *
 * The native side (`ios/Tickdown/DRCustomMetadata.mm`) already seeds the device
 * identifier, session, version and environment at launch — before JavaScript
 * runs, because a threat found during startup would otherwise be reported with
 * nothing to identify it. This module is for what only JavaScript knows, and
 * only later: who signed in, which flow was open.
 *
 * Absent on Android and in tests, so every call degrades to a no-op.
 *
 * Only four of the five slots the SDK allows are used at launch, leaving one
 * free. Going over drops keys rather than failing, so keep additions to one at
 * a time. See "Part 9. Custom Metadata" in the SDK documentation.
 */

type DeviceIdentityNative = {
  getDeviceUUID(): Promise<string>;
  setCustomMetadata(metadata: Record<string, string>): Promise<boolean>;
};

const native: DeviceIdentityNative | undefined =
  Platform.OS === 'ios' ? NativeModules.DeviceIdentityBridge : undefined;

export const hasDeviceIdentityModule = Boolean(native);

/**
 * The identifier this install reports under. Random, stable across launches and
 * across a reinstall, and meaningless until something records which account was
 * using it — that mapping belongs on our own backend, never in the report.
 *
 * Returns null where the module is unavailable.
 */
export async function getDeviceUUID(): Promise<string | null> {
  if (!native) {
    return null;
  }
  try {
    return await native.getDeviceUUID();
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
