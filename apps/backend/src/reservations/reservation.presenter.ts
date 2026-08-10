import type { Prisma } from '@solis/database';

export const reservationInclude = {
  chargingSession: { select: { id: true, status: true } },
  connector: {
    select: {
      code: true,
      id: true,
      number: true,
      plugType: true,
      evse: {
        select: {
          id: true,
          chargePoint: { select: { id: true } },
        },
      },
    },
  },
  station: {
    select: { address: true, city: true, id: true, name: true, state: true },
  },
  vehicle: { select: { brand: true, id: true, model: true, nickname: true } },
} satisfies Prisma.ReservationInclude;

export type ReservationRecord = Prisma.ReservationGetPayload<{
  include: typeof reservationInclude;
}>;

export function toReservationDto(reservation: ReservationRecord) {
  return {
    activatedAt: reservation.activatedAt?.toISOString() ?? null,
    arrivalDeadlineAt: reservation.arrivalDeadlineAt.toISOString(),
    cancelledAt: reservation.cancelledAt?.toISOString() ?? null,
    cancellationReason: reservation.cancellationReason,
    chargingSession: reservation.chargingSession,
    completedAt: reservation.completedAt?.toISOString() ?? null,
    confirmedAt: reservation.confirmedAt?.toISOString() ?? null,
    connector: {
      chargePointId: reservation.connector.evse.chargePoint.id,
      code: reservation.connector.code,
      evseId: reservation.connector.evse.id,
      id: reservation.connector.id,
      number: reservation.connector.number,
      plugType: reservation.connector.plugType,
    },
    createdAt: reservation.createdAt.toISOString(),
    endsAt: reservation.endsAt.toISOString(),
    expiredAt: reservation.expiredAt?.toISOString() ?? null,
    id: reservation.id,
    noShowAt: reservation.noShowAt?.toISOString() ?? null,
    startsAt: reservation.startsAt.toISOString(),
    station: {
      address: [
        reservation.station.address,
        reservation.station.city,
        reservation.station.state,
      ]
        .filter(Boolean)
        .join(' - '),
      id: reservation.station.id,
      name: reservation.station.name,
    },
    status: reservation.status,
    vehicle: reservation.vehicle,
    version: reservation.version,
  };
}
