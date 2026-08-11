export const SMART_RANKING_VERSION = 'rules-v1';

export interface SmartRankingPreferences {
  preferredPlugTypes?: string[];
  preferredStationIds?: string[];
}

export interface SmartRankingConnector {
  currentType: string;
  maximumPowerKw: number;
  plugType: string;
  status: string;
}

export interface SmartRankingCandidate {
  connectors: SmartRankingConnector[];
  distanceKm: number;
  historicalVisits?: number;
  id: string;
  name: string;
  pricePerKwh: number;
  queueSize?: number;
  status: string;
}

export interface SmartVehicleCapabilities {
  maximumAcPowerKw?: number | null;
  maximumDcPowerKw?: number | null;
  plugTypes: string[];
}

export interface SmartScoreComponents {
  availability: number;
  distance: number;
  power: number;
  preference: number;
  price: number;
  queue: number;
}

export interface SmartRankedCandidate {
  availableConnectors: number;
  components: SmartScoreComponents;
  effectivePowerKw: number;
  explanation: string[];
  id: string;
  name: string;
  score: number;
}

export interface SmartRankingResult {
  fallbackUsed: boolean;
  recommendations: SmartRankedCandidate[];
}

const weights: Record<keyof SmartScoreComponents, number> = {
  availability: 0.25,
  distance: 0.25,
  power: 0.15,
  preference: 0.05,
  price: 0.2,
  queue: 0.1,
};

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function rounded(value: number, digits = 4): number {
  return Number(value.toFixed(digits));
}

function compatibleConnectors(
  candidate: SmartRankingCandidate,
  vehicle: SmartVehicleCapabilities,
): SmartRankingConnector[] {
  const plugs = new Set(vehicle.plugTypes.map((plug) => plug.toUpperCase()));
  return candidate.connectors.filter((connector) => plugs.has(connector.plugType.toUpperCase()));
}

function effectivePower(
  connector: SmartRankingConnector,
  vehicle: SmartVehicleCapabilities,
): number {
  const vehicleLimit = connector.currentType.toUpperCase() === 'DC'
    ? vehicle.maximumDcPowerKw
    : vehicle.maximumAcPowerKw;
  return Math.max(0, Math.min(connector.maximumPowerKw, vehicleLimit ?? connector.maximumPowerKw));
}

export function rankStations(
  candidates: SmartRankingCandidate[],
  vehicle: SmartVehicleCapabilities,
  preferences: SmartRankingPreferences = {},
): SmartRankingResult {
  const eligible = candidates
    .filter((candidate) => !['OFFLINE', 'MAINTENANCE'].includes(candidate.status.toUpperCase()))
    .map((candidate) => ({
      candidate,
      compatible: compatibleConnectors(candidate, vehicle),
    }))
    .filter(({ compatible }) => compatible.length > 0);

  const available = eligible.filter(({ compatible }) =>
    compatible.some((connector) => connector.status.toUpperCase() === 'AVAILABLE'),
  );
  const considered = available.length > 0 ? available : eligible;
  if (considered.length === 0) return { fallbackUsed: false, recommendations: [] };

  const fallbackUsed = available.length === 0;
  const maxDistance = Math.max(...considered.map(({ candidate }) => candidate.distanceKm), 1);
  const prices = considered.map(({ candidate }) => candidate.pricePerKwh);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const powers = considered.map(({ compatible }) =>
    Math.max(...compatible.map((connector) => effectivePower(connector, vehicle))),
  );
  const maxPower = Math.max(...powers, 1);
  const maxVisits = Math.max(
    ...considered.map(({ candidate }) => candidate.historicalVisits ?? 0),
    1,
  );

  const ranked = considered.map(({ candidate, compatible }) => {
    const availableConnectors = compatible.filter(
      (connector) => connector.status.toUpperCase() === 'AVAILABLE',
    ).length;
    const power = Math.max(...compatible.map((connector) => effectivePower(connector, vehicle)));
    const explicitPreference = preferences.preferredStationIds?.includes(candidate.id) ? 1 : 0;
    const historyPreference = (candidate.historicalVisits ?? 0) / maxVisits;
    const preferredPlugs = new Set((preferences.preferredPlugTypes ?? []).map((plug) => plug.toUpperCase()));
    const plugPreference = preferredPlugs.size > 0 && compatible.some((connector) => preferredPlugs.has(connector.plugType.toUpperCase())) ? 1 : 0;
    const components: SmartScoreComponents = {
      availability: clamp(availableConnectors / compatible.length),
      distance: clamp(1 - candidate.distanceKm / maxDistance),
      power: clamp(power / maxPower),
      preference: clamp(explicitPreference * 0.6 + historyPreference * 0.25 + plugPreference * 0.15),
      price: maxPrice === minPrice ? 1 : clamp((maxPrice - candidate.pricePerKwh) / (maxPrice - minPrice)),
      queue: clamp(1 / (1 + (candidate.queueSize ?? 0))),
    };
    const score = rounded(
      Object.entries(components).reduce(
        (total, [name, value]) => total + value * weights[name as keyof SmartScoreComponents],
        0,
      ) * 100,
      2,
    );
    const explanation = [
      `${availableConnectors} conector(es) compatível(is) disponível(is)`,
      `${candidate.distanceKm.toFixed(1)} km de distância`,
      `${power.toFixed(1)} kW efetivos estimados`,
      `R$ ${candidate.pricePerKwh.toFixed(2)}/kWh`,
    ];
    if (explicitPreference) explanation.push('Estação marcada como preferida');
    if (fallbackUsed) explanation.push('Alternativa compatível; disponibilidade imediata não confirmada');
    return {
      availableConnectors,
      components: {
        availability: rounded(components.availability),
        distance: rounded(components.distance),
        power: rounded(components.power),
        preference: rounded(components.preference),
        price: rounded(components.price),
        queue: rounded(components.queue),
      },
      effectivePowerKw: rounded(power, 2),
      explanation,
      id: candidate.id,
      name: candidate.name,
      score,
    };
  });

  ranked.sort((left, right) =>
    right.score - left.score ||
    candidates.find((item) => item.id === left.id)!.distanceKm - candidates.find((item) => item.id === right.id)!.distanceKm ||
    left.id.localeCompare(right.id),
  );
  return { fallbackUsed, recommendations: ranked };
}
