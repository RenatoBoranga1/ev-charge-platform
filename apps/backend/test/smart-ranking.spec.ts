import { rankStations } from '../src/smart-features/domain/ranking';

const vehicle = {
  maximumAcPowerKw: 11,
  maximumDcPowerKw: 100,
  plugTypes: ['CCS2', 'TYPE_2'],
};

function station(overrides: Record<string, unknown> = {}) {
  return {
    connectors: [{ currentType: 'DC', maximumPowerKw: 150, plugType: 'CCS2', status: 'AVAILABLE' }],
    distanceKm: 5,
    id: 'station-a',
    name: 'Solis Centro',
    pricePerKwh: 2,
    status: 'AVAILABLE',
    ...overrides,
  };
}

describe('smart station ranking', () => {
  it('is deterministic, normalized and explainable', () => {
    const candidates = [
      station(),
      station({ distanceKm: 2, id: 'station-b', name: 'Solis Norte', pricePerKwh: 2.5 }),
    ];
    const first = rankStations(candidates, vehicle);
    const second = rankStations([...candidates].reverse(), vehicle);

    expect(first).toEqual(second);
    expect(first.recommendations).toHaveLength(2);
    expect(first.recommendations[0]?.score).toBeGreaterThanOrEqual(0);
    expect(first.recommendations[0]?.score).toBeLessThanOrEqual(100);
    expect(first.recommendations[0]?.explanation).toEqual(
      expect.arrayContaining([expect.stringContaining('km'), expect.stringContaining('kW')]),
    );
  });

  it('eliminates incompatible and unavailable stations before scoring', () => {
    const result = rankStations([
      station({ id: 'offline', status: 'OFFLINE' }),
      station({ connectors: [{ currentType: 'AC', maximumPowerKw: 22, plugType: 'CHADEMO', status: 'AVAILABLE' }], id: 'wrong-plug' }),
      station({ id: 'eligible' }),
    ], vehicle);
    expect(result.recommendations.map(({ id }) => id)).toEqual(['eligible']);
  });

  it('uses a transparent fallback only when no compatible connector is available now', () => {
    const result = rankStations([
      station({ connectors: [{ currentType: 'DC', maximumPowerKw: 50, plugType: 'CCS2', status: 'OCCUPIED' }] }),
    ], vehicle);
    expect(result.fallbackUsed).toBe(true);
    expect(result.recommendations[0]?.explanation.at(-1)).toContain('Alternativa compatível');
  });

  it('honors explicit preference without bypassing hard compatibility filters', () => {
    const result = rankStations([
      station({ id: 'normal' }),
      station({ distanceKm: 5, id: 'favorite', pricePerKwh: 2 }),
      station({ connectors: [], id: 'invalid-favorite' }),
    ], vehicle, { preferredStationIds: ['favorite', 'invalid-favorite'] });
    expect(result.recommendations[0]?.id).toBe('favorite');
    expect(result.recommendations.some(({ id }) => id === 'invalid-favorite')).toBe(false);
  });

  it('returns an empty result for an empty or entirely incompatible catalogue', () => {
    expect(rankStations([], vehicle)).toEqual({ fallbackUsed: false, recommendations: [] });
    expect(rankStations([station({ connectors: [] })], vehicle).recommendations).toEqual([]);
  });
});
