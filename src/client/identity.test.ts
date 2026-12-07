import { ensureClientId, recordEvent } from './identity';
import { generateClientId } from '../domain/clientId';
import { getAppInfo, getClientId, getDeviceKey, setClientId } from '../native/deviceIdentity';
import { addDoc, setDoc } from '@react-native-firebase/firestore';
import { signInAnonymously } from '@react-native-firebase/auth';

jest.mock('../native/deviceIdentity');

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: null })),
  signInAnonymously: jest.fn(() => Promise.resolve({})),
}));

jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: jest.fn(() => ({})),
  // The path pieces are all these stand-ins need to carry; the assertions
  // below read them back to check which identifier was claimed.
  doc: jest.fn((_db: unknown, ...path: string[]) => ({ path: path.join('/') })),
  collection: jest.fn((_db: unknown, ...path: string[]) => ({ path: path.join('/') })),
  setDoc: jest.fn(() => Promise.resolve()),
  addDoc: jest.fn(() => Promise.resolve({})),
  serverTimestamp: jest.fn(() => 'SERVER_TIME'),
}));

const mocked = {
  getClientId: getClientId as jest.MockedFunction<typeof getClientId>,
  getDeviceKey: getDeviceKey as jest.MockedFunction<typeof getDeviceKey>,
  setClientId: setClientId as jest.MockedFunction<typeof setClientId>,
  getAppInfo: getAppInfo as jest.MockedFunction<typeof getAppInfo>,
  setDoc: setDoc as jest.MockedFunction<typeof setDoc>,
  addDoc: addDoc as jest.MockedFunction<typeof addDoc>,
  signInAnonymously: signInAnonymously as jest.MockedFunction<typeof signInAnonymously>,
};

const DEVICE = 'A1B2C3D4-0000-4000-8000-000000000001';
const NOON = new Date('2026-09-21T12:00:00.000Z');

function denied() {
  return Promise.reject(Object.assign(new Error('denied'), { code: 'firestore/permission-denied' }));
}

function unavailable() {
  return Promise.reject(Object.assign(new Error('offline'), { code: 'firestore/unavailable' }));
}

/** What the claim wrote, in the order the claims happened. */
function claimedIds(): string[] {
  return mocked.setDoc.mock.calls.map(call => (call[0] as unknown as { path: string }).path);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mocked.getClientId.mockResolvedValue(null);
  mocked.getDeviceKey.mockResolvedValue(DEVICE);
  mocked.setClientId.mockResolvedValue(true);
  mocked.getAppInfo.mockResolvedValue({ version: '1.2.0', build: '48' });
  mocked.setDoc.mockResolvedValue(undefined);
});

describe('ensureClientId', () => {
  it('does no work at all once the Keychain holds an identifier', async () => {
    mocked.getClientId.mockResolvedValue('CDMKBEA2');

    await expect(ensureClientId(NOON)).resolves.toEqual({ clientId: 'CDMKBEA2', minted: false });
    expect(mocked.setDoc).not.toHaveBeenCalled();
    expect(mocked.signInAnonymously).not.toHaveBeenCalled();
    expect(mocked.getDeviceKey).not.toHaveBeenCalled();
  });

  it('claims the first candidate and stores it', async () => {
    const expected = generateClientId({ deviceKey: DEVICE, at: NOON, attempt: 0 });

    await expect(ensureClientId(NOON)).resolves.toEqual({ clientId: expected, minted: true });
    expect(claimedIds()).toEqual([`clients/${expected}`]);
    expect(mocked.setClientId).toHaveBeenCalledWith(expected);
  });

  it('writes the identifier, the server clock and the installed version', async () => {
    await ensureClientId(NOON);

    expect(mocked.setDoc.mock.calls[0][1]).toEqual({
      clientId: generateClientId({ deviceKey: DEVICE, at: NOON, attempt: 0 }),
      createdAt: 'SERVER_TIME',
      platform: 'ios',
      firstVersion: '1.2.0',
      firstBuild: '48',
    });
  });

  it('moves to the next candidate when the identifier is already taken', async () => {
    mocked.setDoc.mockImplementationOnce(denied).mockImplementationOnce(denied);

    const third = generateClientId({ deviceKey: DEVICE, at: NOON, attempt: 2 });
    await expect(ensureClientId(NOON)).resolves.toEqual({ clientId: third, minted: true });
    expect(claimedIds()).toEqual([
      `clients/${generateClientId({ deviceKey: DEVICE, at: NOON, attempt: 0 })}`,
      `clients/${generateClientId({ deviceKey: DEVICE, at: NOON, attempt: 1 })}`,
      `clients/${third}`,
    ]);
  });

  it('gives up after eight refusals rather than hammering Firestore', async () => {
    mocked.setDoc.mockImplementation(denied);

    await expect(ensureClientId(NOON)).resolves.toBeNull();
    expect(mocked.setDoc).toHaveBeenCalledTimes(8);
    expect(mocked.setClientId).not.toHaveBeenCalled();
  });

  it('stops on a network failure instead of burning candidates', async () => {
    mocked.setDoc.mockImplementation(unavailable);

    await expect(ensureClientId(NOON)).resolves.toBeNull();
    // One attempt, not eight: the identifier was never shown to be taken.
    expect(mocked.setDoc).toHaveBeenCalledTimes(1);
  });

  it('defers to the Keychain when it refuses the identifier just claimed', async () => {
    mocked.setClientId.mockResolvedValue(false);
    mocked.getClientId.mockResolvedValueOnce(null).mockResolvedValue('CDOLDONE');

    await expect(ensureClientId(NOON)).resolves.toEqual({ clientId: 'CDOLDONE', minted: false });
  });

  it('signs in anonymously before writing anything', async () => {
    await ensureClientId(NOON);

    expect(mocked.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(mocked.signInAnonymously.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.setDoc.mock.invocationCallOrder[0],
    );
  });

  it('stays out of the way where there is no native module', async () => {
    mocked.getDeviceKey.mockResolvedValue(null);

    await expect(ensureClientId(NOON)).resolves.toBeNull();
    expect(mocked.setDoc).not.toHaveBeenCalled();
  });

  it('gives up quietly when anonymous sign-in fails', async () => {
    mocked.signInAnonymously.mockRejectedValue(new Error('no network'));

    await expect(ensureClientId(NOON)).resolves.toBeNull();
    expect(mocked.setDoc).not.toHaveBeenCalled();
  });
});

describe('recordEvent', () => {
  it('appends to the install history', async () => {
    await expect(recordEvent('CDMKBEA2', 'install')).resolves.toBe(true);

    expect((mocked.addDoc.mock.calls[0][0] as unknown as { path: string }).path).toBe(
      'clients/CDMKBEA2/events',
    );
    expect(mocked.addDoc.mock.calls[0][1]).toMatchObject({
      type: 'install',
      at: 'SERVER_TIME',
      version: '1.2.0',
      build: '48',
    });
  });

  it('swallows a failure — a lost event is not worth an error path', async () => {
    mocked.addDoc.mockImplementation(unavailable);

    await expect(recordEvent('CDMKBEA2', 'update')).resolves.toBe(false);
  });
});
