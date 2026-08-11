import { predictCharging } from '../src/smart-features/domain/prediction';

const input = {
  batteryCapacityKwh: 60,
  connectorPowerKw: 100,
  consumptionKwhPer100Km: 15,
  initialSoc: 20,
  pricePerKwh: 2,
  targetSoc: 80,
  vehiclePowerLimitKw: 50,
};

describe('smart charging prediction', () => {
  it('respects physical limits and reports uncertainty and assumptions', () => {
    const prediction = predictCharging(input);
    expect(prediction.predictedEnergyKwh).toBe(36);
    expect(prediction.basis.effectivePowerKw).toBe(42.5);
    expect(prediction.confidence).toBe('LOW');
    expect(prediction.minimumDurationSeconds).toBeLessThan(prediction.expectedDurationSeconds);
    expect(prediction.maximumDurationSeconds).toBeGreaterThan(prediction.expectedDurationSeconds);
    expect(prediction.addedRangeKm).toBe(240);
    expect(prediction.basis.assumptions).toContain('Sem telemetria ou histórico; intervalo ampliado');
  });

  it('raises confidence and narrows the range with measured power', () => {
    const fallback = predictCharging(input);
    const observed = predictCharging({ ...input, observedPowerKw: 40 });
    expect(observed.confidence).toBe('HIGH');
    expect(observed.maximumDurationSeconds - observed.minimumDurationSeconds)
      .toBeLessThan(fallback.maximumDurationSeconds - fallback.minimumDurationSeconds);
  });

  it('uses historical evidence when live telemetry is absent', () => {
    expect(predictCharging({ ...input, historicalAveragePowerKw: 30 }).confidence).toBe('MEDIUM');
  });

  it('includes tariff fees without claiming exact precision', () => {
    const result = predictCharging({ ...input, activationFee: 3, parkingPricePerHour: 5 });
    expect(result.expectedCost).toBeGreaterThan(75);
    expect(result.minimumCost).toBeLessThan(result.expectedCost);
    expect(result.maximumCost).toBeGreaterThan(result.expectedCost);
  });

  it('rejects impossible state and invalid physical inputs', () => {
    expect(() => predictCharging({ ...input, targetSoc: 10 })).toThrow('carga-alvo');
    expect(() => predictCharging({ ...input, batteryCapacityKwh: 0 })).toThrow('positivas');
    expect(() => predictCharging({ ...input, connectorPowerKw: 0 })).toThrow('positivas');
  });
});
