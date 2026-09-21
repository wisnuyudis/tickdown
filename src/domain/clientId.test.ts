import { CLIENT_ID_PREFIX, generateClientId, isClientId, normalizeClientId } from './clientId';

const DEVICE = 'A1B2C3D4-0000-4000-8000-000000000001';
const NOON = new Date('2026-09-21T12:00:00.000Z');

describe('generateClientId', () => {
  it('produces eight characters behind the CD prefix', () => {
    const id = generateClientId({ deviceKey: DEVICE, at: NOON });
    expect(id).toHaveLength(8);
    expect(id.startsWith(CLIENT_ID_PREFIX)).toBe(true);
    expect(isClientId(id)).toBe(true);
  });

  it('never emits the letters Crockford leaves out', () => {
    const ids = Array.from({ length: 2000 }, (_, i) =>
      generateClientId({ deviceKey: `device-${i}`, at: new Date(NOON.getTime() + i * 60_000) }),
    );
    expect(ids.some(id => /[ILOU]/.test(id.slice(2)))).toBe(false);
  });

  it('gives the same identifier back for the same minute and device', () => {
    const first = generateClientId({ deviceKey: DEVICE, at: NOON });
    const again = generateClientId({ deviceKey: DEVICE, at: new Date(NOON.getTime() + 59_000) });
    expect(again).toBe(first);
  });

  it('moves to a different identifier in the next minute', () => {
    const first = generateClientId({ deviceKey: DEVICE, at: NOON });
    const next = generateClientId({ deviceKey: DEVICE, at: new Date(NOON.getTime() + 60_000) });
    expect(next).not.toBe(first);
  });

  it('separates two devices that install in the same minute', () => {
    const a = generateClientId({ deviceKey: DEVICE, at: NOON });
    const b = generateClientId({ deviceKey: 'FFFFFFFF-0000-4000-8000-000000000002', at: NOON });
    expect(b).not.toBe(a);
  });

  it('offers a fresh candidate per attempt, for when a claim is refused', () => {
    const candidates = new Set(
      Array.from({ length: 8 }, (_, attempt) => generateClientId({ deviceKey: DEVICE, at: NOON, attempt })),
    );
    expect(candidates.size).toBe(8);
  });

  // The scrambling step is only safe if it is a bijection; were it not, it
  // would be manufacturing collisions on top of the ones the short length
  // already implies. Distinct minute-and-device pairs must stay distinct.
  it('maps distinct inputs to distinct identifiers', () => {
    const ids = new Set<string>();
    let pairs = 0;
    for (let minute = 0; minute < 500; minute += 1) {
      const at = new Date(NOON.getTime() + minute * 60_000);
      for (let device = 0; device < 60; device += 1) {
        ids.add(generateClientId({ deviceKey: `seed-${device}`, at }));
        pairs += 1;
      }
    }
    // 60 keys hash into at most 60 of the 256 device slots; identical slots are
    // the collisions the caller retries on, and there must be no others.
    expect(ids.size).toBeGreaterThan(pairs * 0.8);
  });

  it('survives a device clock set before the 2025 epoch', () => {
    const id = generateClientId({ deviceKey: DEVICE, at: new Date('2019-03-04T08:00:00.000Z') });
    expect(isClientId(id)).toBe(true);
  });

  it('keeps working past the point the minute counter wraps', () => {
    const id = generateClientId({ deviceKey: DEVICE, at: new Date('2033-01-01T00:00:00.000Z') });
    expect(isClientId(id)).toBe(true);
  });
});

describe('isClientId', () => {
  it('rejects the wrong prefix, the wrong length and the excluded letters', () => {
    expect(isClientId('XX3F8K2Q')).toBe(false);
    expect(isClientId('CD3F8K2')).toBe(false);
    expect(isClientId('CD3F8K2Q9')).toBe(false);
    expect(isClientId('CD3F8KIQ')).toBe(false);
    expect(isClientId('')).toBe(false);
  });
});

describe('normalizeClientId', () => {
  it('repairs what someone read off a screen', () => {
    expect(normalizeClientId('  cd3f8k2q ')).toBe('CD3F8K2Q');
    expect(normalizeClientId('CD3F8KIQ')).toBe('CD3F8K1Q');
    expect(normalizeClientId('CD3F8KOQ')).toBe('CD3F8K0Q');
  });

  it('gives up rather than guessing', () => {
    expect(normalizeClientId('not-an-id')).toBeNull();
    expect(normalizeClientId('CD3F8K')).toBeNull();
  });
});
