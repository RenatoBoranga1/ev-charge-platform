import { randomUUID } from 'node:crypto';

const baseUrl = process.env.API_URL ?? 'http://localhost:8000';

async function request(path, options = {}) {
  const response = await fetch(baseUrl + path, options);
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`HTTP ${response.status} ${path}: ${text}`);
  return body;
}

function authenticated(token, options = {}) {
  return {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  };
}

const session = await request('/v1/auth/login', {
  body: JSON.stringify({
    email: 'marina.souza@example.com',
    password: process.env.DEMO_USER_PASSWORD ?? 'solis-demo',
  }),
  headers: { 'Content-Type': 'application/json' },
  method: 'POST',
});
const token = session.tokens.accessToken;
const vehicles = await request('/v1/users/me/vehicles', authenticated(token));
const vehicle = vehicles.find((item) => item.isDefault) ?? vehicles[0];
if (!vehicle) throw new Error('Seed did not provide a vehicle.');

const query = new URLSearchParams({
  distanceKm: '25',
  latitude: '-23.55052',
  longitude: '-46.633308',
  maximumPricePerKwh: '100',
  minimumPowerKw: '0',
  vehicleId: vehicle.id,
});
const ranked = await request(`/v1/smart/recommendations?${query}`, authenticated(token));
const top = ranked.recommendations[0];
if (!top || !top.explanation?.length || !Number.isFinite(top.score)) {
  throw new Error('Ranking did not return an explainable recommendation.');
}
await request(`/v1/smart/recommendations/${ranked.eventId}/feedback`, authenticated(token, {
  body: JSON.stringify({ feedbackType: 'SELECTED', stationId: top.station.id }),
  method: 'POST',
}));

const connector = top.station.connectors.find((item) => item.status === 'AVAILABLE') ?? top.station.connectors[0];
if (!connector) throw new Error('Recommendation did not expose a compatible connector.');
const prediction = await request('/v1/smart/predictions', authenticated(token, {
  body: JSON.stringify({ connectorId: connector.id, initialSoc: 30, targetSoc: 80, vehicleId: vehicle.id }),
  method: 'POST',
}));
if (!(prediction.minimumCost <= prediction.expectedCost && prediction.expectedCost <= prediction.maximumCost)) {
  throw new Error('Prediction confidence interval is inconsistent.');
}

const preferences = await request('/v1/smart/preferences', authenticated(token));
await request('/v1/smart/preferences', authenticated(token, {
  body: JSON.stringify({
    personalizationEnabled: preferences.personalizationEnabled,
    preferredStationIds: [top.station.id],
    recordVersion: preferences.recordVersion,
  }),
  method: 'PATCH',
}));
const assistant = await request('/v1/smart/assistant/messages', authenticated(token, {
  body: JSON.stringify({ latitude: -23.55052, longitude: -46.633308, message: 'Qual estação próxima é melhor para mim?' }),
  method: 'POST',
}));
if (assistant.source !== 'allowlisted-tools' || assistant.intent !== 'recommendations') {
  throw new Error('Assistant escaped the allowlisted tool path.');
}

const startsAt = new Date(Date.now() + 10 * 24 * 60 * 60_000);
const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
const key = `e2e-phase9-${randomUUID()}`;
const reservation = await request('/v1/reservations', authenticated(token, {
  body: JSON.stringify({ connectorId: connector.id, endsAt: endsAt.toISOString(), startsAt: startsAt.toISOString(), vehicleId: vehicle.id }),
  headers: { 'Idempotency-Key': key },
  method: 'POST',
}));
await request(`/v1/reservations/${reservation.id}/cancel`, authenticated(token, {
  body: JSON.stringify({ reason: 'Limpeza do E2E Fase 9.', version: reservation.version }),
  headers: { 'Idempotency-Key': `${key}-cancel` },
  method: 'POST',
}));

console.log(JSON.stringify({
  assistantAllowlisted: true,
  confidence: prediction.confidence,
  explanationCount: top.explanation.length,
  predictionIntervalValid: true,
  recommendationEventId: ranked.eventId,
  reservationValidated: true,
  selectedStationId: top.station.id,
}));
