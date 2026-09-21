/* eslint-env jest */
/**
 * AsyncStorage is a native module, so tests get an in-memory stand-in.
 * (v3 no longer ships its own jest mock.)
 */
jest.mock('@react-native-async-storage/async-storage', () => {
  let store = {};
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(key => Promise.resolve(key in store ? store[key] : null)),
      setItem: jest.fn((key, value) => {
        store[key] = value;
        return Promise.resolve();
      },),
      removeItem: jest.fn(key => {
        delete store[key];
        return Promise.resolve();
      }),
      clear: jest.fn(() => {
        store = {};
        return Promise.resolve();
      }),
    },
  };
});

/**
 * @react-native-firebase ships ES modules that Jest will not load, and every
 * call into it needs a native module that does not exist in a test anyway.
 *
 * These are the bare shapes needed for a module to import cleanly. Tests that
 * actually care what gets written — `src/client/identity.test.ts` — replace
 * them with their own stand-ins that record the calls.
 */
jest.mock('@react-native-firebase/app', () => ({
  __esModule: true,
  getApp: jest.fn(() => ({})),
  initializeApp: jest.fn(() => ({})),
}));

jest.mock('@react-native-firebase/auth', () => ({
  __esModule: true,
  getAuth: jest.fn(() => ({ currentUser: null })),
  signInAnonymously: jest.fn(() => Promise.resolve({})),
}));

jest.mock('@react-native-firebase/firestore', () => ({
  __esModule: true,
  getFirestore: jest.fn(() => ({})),
  doc: jest.fn(() => ({})),
  collection: jest.fn(() => ({})),
  setDoc: jest.fn(() => Promise.resolve()),
  addDoc: jest.fn(() => Promise.resolve({})),
  serverTimestamp: jest.fn(() => 'SERVER_TIME'),
}));
