import AsyncStorage from '@react-native-async-storage/async-storage';

import { completeOnboarding, pendingOnboarding, resetOnboarding } from './onboarding';
import { ensureClientId, recordEvent } from './identity';
import { getAppInfo } from '../native/deviceIdentity';

// A factory, not automocking: automocking loads the real module to work out
// the shape of the mock, and the real module reaches @react-native-firebase,
// which ships ES modules that Jest will not load. Nothing here needs the real
// implementation — `identity.test.ts` covers it.
jest.mock('./identity', () => ({
  ensureClientId: jest.fn(),
  recordEvent: jest.fn(),
}));
jest.mock('../native/deviceIdentity');

const mocked = {
  getAppInfo: getAppInfo as jest.MockedFunction<typeof getAppInfo>,
  ensureClientId: ensureClientId as jest.MockedFunction<typeof ensureClientId>,
  recordEvent: recordEvent as jest.MockedFunction<typeof recordEvent>,
};

const V1 = { version: '1.2.0', build: '48' };
const V2 = { version: '1.3.0', build: '51' };

beforeEach(async () => {
  jest.clearAllMocks();
  await resetOnboarding();
  mocked.getAppInfo.mockResolvedValue(V1);
  mocked.ensureClientId.mockResolvedValue({ clientId: 'CDMKBEA2', minted: true });
  mocked.recordEvent.mockResolvedValue(true);
});

describe('pendingOnboarding', () => {
  it('calls the first launch an install', async () => {
    await expect(pendingOnboarding()).resolves.toBe('install');
  });

  it('says nothing on every launch after that', async () => {
    await completeOnboarding('install');

    await expect(pendingOnboarding()).resolves.toBeNull();
  });

  it('calls a new version an update', async () => {
    await completeOnboarding('install');
    mocked.getAppInfo.mockResolvedValue(V2);

    await expect(pendingOnboarding()).resolves.toBe('update');
  });

  it('notices a new build of the same version', async () => {
    await completeOnboarding('install');
    mocked.getAppInfo.mockResolvedValue({ version: '1.2.0', build: '49' });

    await expect(pendingOnboarding()).resolves.toBe('update');
  });

  it('stays quiet where the app version cannot be read', async () => {
    mocked.getAppInfo.mockResolvedValue(null);

    await expect(pendingOnboarding()).resolves.toBeNull();
  });

  it('treats an unreadable flag as never having onboarded', async () => {
    await AsyncStorage.setItem('tickdown/onboarding/v1', 'not json');

    await expect(pendingOnboarding()).resolves.toBe('install');
  });
});

describe('completeOnboarding', () => {
  it('records the reason and the completion against the identifier', async () => {
    await expect(completeOnboarding('install')).resolves.toBe('CDMKBEA2');

    expect(mocked.recordEvent.mock.calls).toEqual([
      ['CDMKBEA2', 'install'],
      ['CDMKBEA2', 'onboarding_completed'],
    ]);
  });

  // The install would otherwise be missing from analytics for good, so it is
  // worth one more onboarding screen to get another attempt at it.
  it('leaves onboarding pending when no identifier could be claimed', async () => {
    mocked.ensureClientId.mockResolvedValue(null);

    await expect(completeOnboarding('install')).resolves.toBeNull();
    await expect(pendingOnboarding()).resolves.toBe('install');
    expect(mocked.recordEvent).not.toHaveBeenCalled();
  });

  it('keeps the identifier a reinstall already had, and logs a second install', async () => {
    mocked.ensureClientId.mockResolvedValue({ clientId: 'CDMKBEA2', minted: false });

    await expect(completeOnboarding('install')).resolves.toBe('CDMKBEA2');
    expect(mocked.recordEvent).toHaveBeenCalledWith('CDMKBEA2', 'install');
  });
});
