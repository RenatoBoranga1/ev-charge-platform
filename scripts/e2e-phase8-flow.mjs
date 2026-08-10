import { randomInt, randomUUID } from 'node:crypto';

const baseUrl = process.env.API_URL ?? 'http://localhost:8000';
const runId = `${Date.now().toString(36)}-${process.pid}-${randomUUID().slice(0, 8)}`;

async function request(path, options = {}) {
  const response = await fetch(baseUrl + path, options);
  const raw = await response.text();
  const body = raw ? JSON.parse(raw) : null;
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} ${path}: ${JSON.stringify(body)}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function authenticated(accessToken, options = {}) {
  return {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  };
}

const login = await request('/v1/auth/login', {
  body: JSON.stringify({
    email: 'marina.souza@example.com',
    password: process.env.DEMO_USER_PASSWORD ?? 'solis-demo',
  }),
  headers: { 'Content-Type': 'application/json' },
  method: 'POST',
});
const accessToken = login.tokens.accessToken;
const stationId = 'ef5a80bb-2090-45cb-83cd-bc04fc5e9a01';
const station = await request(`/v1/stations/${stationId}`, authenticated(accessToken));
const vehicles = await request('/v1/users/me/vehicles', authenticated(accessToken));
const connector = station.connectors.find((candidate) => candidate.status === 'AVAILABLE');
const vehicle = vehicles[0];
if (!connector || !vehicle) {
  throw new Error('Seed did not provide an available connector and vehicle.');
}

const blockingStatuses = new Set(['ACTIVE', 'CONFIRMED', 'PENDING']);
const existingReservations = await request('/v1/reservations', authenticated(accessToken));
const searchStart = randomInt(0, 120);
let startsAt;
let endsAt;
for (let candidate = 0; candidate < 240; candidate += 1) {
  const slot = (searchStart + candidate) % 240;
  const candidateStartsAt = new Date(Date.now() + (7 * 24 + slot * 2) * 60 * 60_000);
  const candidateEndsAt = new Date(candidateStartsAt.getTime() + 60 * 60_000);
  const userHasConflict = existingReservations.some(
    (reservation) =>
      blockingStatuses.has(reservation.status) &&
      new Date(reservation.endsAt) > candidateStartsAt &&
      new Date(reservation.startsAt) < candidateEndsAt,
  );
  if (userHasConflict) continue;
  const query = new URLSearchParams({
    connectorId: connector.id,
    endsAt: candidateEndsAt.toISOString(),
    startsAt: candidateStartsAt.toISOString(),
  });
  const availability = await request(
    `/v1/reservations/availability?${query}`,
    authenticated(accessToken),
  );
  if (availability.available) {
    startsAt = candidateStartsAt;
    endsAt = candidateEndsAt;
    break;
  }
}
if (!startsAt || !endsAt) throw new Error('Could not find an available reservation slot.');
const createKey = `e2e-phase8-reservation-${runId}`;
const reservationBody = {
  connectorId: connector.id,
  endsAt: endsAt.toISOString(),
  startsAt: startsAt.toISOString(),
};
const reservation = await request(
  '/v1/reservations',
  authenticated(accessToken, {
    body: JSON.stringify(reservationBody),
    headers: { 'Idempotency-Key': createKey },
    method: 'POST',
  }),
);
const replay = await request(
  '/v1/reservations',
  authenticated(accessToken, {
    body: JSON.stringify(reservationBody),
    headers: { 'Idempotency-Key': createKey },
    method: 'POST',
  }),
);
if (reservation.id !== replay.id || reservation.status !== 'CONFIRMED') {
  throw new Error('Reservation creation is not idempotent or was not confirmed.');
}

let overlapRejected = false;
try {
  await request(
    '/v1/reservations',
    authenticated(accessToken, {
      body: JSON.stringify(reservationBody),
      headers: { 'Idempotency-Key': `${createKey}-conflict` },
      method: 'POST',
    }),
  );
} catch (error) {
  overlapRejected = error.status === 409;
}
if (!overlapRejected) throw new Error('Overlapping reservation was not rejected.');

const support = await request(
  '/v1/support/tickets',
  authenticated(accessToken, {
    body: JSON.stringify({
      category: 'RESERVATION',
      message: `Validacao E2E da reserva ${reservation.id}.`,
      subject: `Reserva E2E ${runId}`,
    }),
    method: 'POST',
  }),
);
const supportWithReply = await request(
  `/v1/support/tickets/${support.id}/messages`,
  authenticated(accessToken, {
    body: JSON.stringify({ body: 'Mensagem adicional do fluxo E2E.' }),
    method: 'POST',
  }),
);
if (supportWithReply.messages.length !== 2) {
  throw new Error('Support conversation did not persist both messages.');
}

let notification = null;
for (let attempt = 0; attempt < 20; attempt += 1) {
  const items = await request('/v1/notifications', authenticated(accessToken));
  notification = items.find(
    (item) =>
      item.eventType === 'ReservationConfirmed' &&
      item.data?.reservationId === reservation.id,
  );
  if (notification) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!notification) throw new Error('Reservation notification was not materialized from Outbox.');
await request(
  `/v1/notifications/${notification.id}/read`,
  authenticated(accessToken, { method: 'POST' }),
);

const cancelKey = `e2e-phase8-cancel-${runId}`;
const cancelled = await request(
  `/v1/reservations/${reservation.id}/cancel`,
  authenticated(accessToken, {
    body: JSON.stringify({ reason: 'Limpeza do E2E.', version: reservation.version }),
    headers: { 'Idempotency-Key': cancelKey },
    method: 'POST',
  }),
);
const cancelReplay = await request(
  `/v1/reservations/${reservation.id}/cancel`,
  authenticated(accessToken, {
    body: JSON.stringify({ reason: 'Limpeza do E2E.', version: reservation.version }),
    headers: { 'Idempotency-Key': cancelKey },
    method: 'POST',
  }),
);
if (cancelled.status !== 'CANCELLED' || cancelled.id !== cancelReplay.id) {
  throw new Error('Reservation cancellation is not idempotent.');
}

const closedSupport = await request(
  `/v1/support/tickets/${support.id}/close`,
  authenticated(accessToken, {
    body: JSON.stringify({ version: supportWithReply.version }),
    method: 'POST',
  }),
);
if (closedSupport.status !== 'CLOSED') throw new Error('Support ticket was not closed.');

const chargingStartsAt = new Date(Date.now() + 5 * 60_000);
const chargingEndsAt = new Date(chargingStartsAt.getTime() + 30 * 60_000);
const chargingReservation = await request(
  '/v1/reservations',
  authenticated(accessToken, {
    body: JSON.stringify({
      connectorId: connector.id,
      endsAt: chargingEndsAt.toISOString(),
      startsAt: chargingStartsAt.toISOString(),
      vehicleId: vehicle.id,
    }),
    headers: { 'Idempotency-Key': `e2e-phase8-charge-reservation-${runId}` },
    method: 'POST',
  }),
);
if (chargingReservation.status !== 'CONFIRMED') {
  throw new Error('Charging reservation was not confirmed.');
}
const chargingSession = await request(
  '/v1/charging-sessions',
  authenticated(accessToken, {
    body: JSON.stringify({
      connectorId: connector.id,
      paymentMethodId: 'account-default',
      reservationId: chargingReservation.id,
      vehicleId: vehicle.id,
    }),
    headers: { 'Idempotency-Key': `e2e-phase8-charge-create-${runId}` },
    method: 'POST',
  }),
);
await request(
  `/v1/charging-sessions/${chargingSession.id}/start`,
  authenticated(accessToken, {
    headers: { 'Idempotency-Key': `e2e-phase8-charge-start-${runId}` },
    method: 'POST',
  }),
);
const activeReservation = await request(
  `/v1/reservations/${chargingReservation.id}`,
  authenticated(accessToken),
);
if (activeReservation.status !== 'ACTIVE') {
  throw new Error('Reservation was not activated with the charging session.');
}
await new Promise((resolve) => setTimeout(resolve, 1200));
await request(
  `/v1/charging-sessions/${chargingSession.id}/stop`,
  authenticated(accessToken, {
    headers: { 'Idempotency-Key': `e2e-phase8-charge-stop-${runId}` },
    method: 'POST',
  }),
);
const completedReservation = await request(
  `/v1/reservations/${chargingReservation.id}`,
  authenticated(accessToken),
);
if (completedReservation.status !== 'COMPLETED') {
  throw new Error('Reservation was not completed with the charging session.');
}

console.log(
  JSON.stringify({
    chargingReservationStatus: completedReservation.status,
    chargingSessionId: chargingSession.id,
    notificationMaterialized: true,
    overlapRejected,
    reservationId: reservation.id,
    reservationReplaySafe: true,
    supportReference: support.referenceCode,
    supportStatus: closedSupport.status,
  }),
);
