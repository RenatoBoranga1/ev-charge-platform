export type PredictionConfidence = 'HIGH' | 'LOW' | 'MEDIUM';

export interface ChargingPredictionInput {
  activationFee?: number;
  batteryCapacityKwh: number;
  connectorPowerKw: number;
  consumptionKwhPer100Km?: number | null;
  historicalAveragePowerKw?: number | null;
  initialSoc: number;
  observedPowerKw?: number | null;
  parkingPricePerHour?: number;
  pricePerKwh: number;
  targetSoc: number;
  vehiclePowerLimitKw?: number | null;
}

export interface ChargingPrediction {
  addedRangeKm: number | null;
  basis: {
    effectivePowerKw: number;
    energyKwh: number;
    assumptions: string[];
  };
  confidence: PredictionConfidence;
  expectedCost: number;
  expectedDurationSeconds: number;
  maximumCost: number;
  maximumDurationSeconds: number;
  minimumCost: number;
  minimumDurationSeconds: number;
  predictedEnergyKwh: number;
}

const round = (value: number, digits = 2): number => Number(value.toFixed(digits));

export function predictCharging(input: ChargingPredictionInput): ChargingPrediction {
  if (input.initialSoc < 0 || input.targetSoc > 100 || input.targetSoc <= input.initialSoc) {
    throw new Error('A carga-alvo deve ser maior que a carga inicial e limitada a 100%.');
  }
  if (input.batteryCapacityKwh <= 0 || input.connectorPowerKw <= 0) {
    throw new Error('Capacidade da bateria e potência do conector devem ser positivas.');
  }
  const energyKwh = input.batteryCapacityKwh * (input.targetSoc - input.initialSoc) / 100;
  const physicalLimit = Math.min(
    input.connectorPowerKw,
    input.vehiclePowerLimitKw && input.vehiclePowerLimitKw > 0
      ? input.vehiclePowerLimitKw
      : input.connectorPowerKw,
  );
  const evidencePower = input.observedPowerKw && input.observedPowerKw > 0
    ? input.observedPowerKw
    : input.historicalAveragePowerKw && input.historicalAveragePowerKw > 0
      ? input.historicalAveragePowerKw
      : physicalLimit;
  const effectivePowerKw = Math.min(physicalLimit, evidencePower) * 0.85;
  const confidence: PredictionConfidence = input.observedPowerKw
    ? 'HIGH'
    : input.historicalAveragePowerKw
      ? 'MEDIUM'
      : 'LOW';
  const uncertainty = confidence === 'HIGH' ? 0.1 : confidence === 'MEDIUM' ? 0.2 : 0.35;
  const expectedDurationSeconds = Math.ceil(energyKwh / effectivePowerKw * 3600);
  const minimumDurationSeconds = Math.max(1, Math.floor(expectedDurationSeconds * (1 - uncertainty)));
  const maximumDurationSeconds = Math.ceil(expectedDurationSeconds * (1 + uncertainty));
  const expectedCost = energyKwh * input.pricePerKwh +
    (input.activationFee ?? 0) +
    expectedDurationSeconds / 3600 * (input.parkingPricePerHour ?? 0);
  const minimumCost = Math.max(0, expectedCost * (1 - uncertainty / 2));
  const maximumCost = expectedCost * (1 + uncertainty / 2);
  const assumptions = [
    'Potência limitada pelo menor valor entre veículo e conector',
    'Eficiência e redução de potência próximas ao SOC alvo estimadas em 85%',
  ];
  if (!input.observedPowerKw && !input.historicalAveragePowerKw) {
    assumptions.push('Sem telemetria ou histórico; intervalo ampliado');
  }

  return {
    addedRangeKm: input.consumptionKwhPer100Km && input.consumptionKwhPer100Km > 0
      ? round(energyKwh / input.consumptionKwhPer100Km * 100, 1)
      : null,
    basis: { assumptions, effectivePowerKw: round(effectivePowerKw), energyKwh: round(energyKwh, 3) },
    confidence,
    expectedCost: round(expectedCost),
    expectedDurationSeconds,
    maximumCost: round(maximumCost),
    maximumDurationSeconds,
    minimumCost: round(minimumCost),
    minimumDurationSeconds,
    predictedEnergyKwh: round(energyKwh, 3),
  };
}
