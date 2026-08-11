import { ConflictException } from '@nestjs/common';
import { ReservationStatus } from '@solis/database';

const transitions: Readonly<Record<ReservationStatus, readonly ReservationStatus[]>> = {
  [ReservationStatus.PENDING]: [
    ReservationStatus.CONFIRMED,
    ReservationStatus.CANCELLED,
    ReservationStatus.EXPIRED,
  ],
  [ReservationStatus.CONFIRMED]: [
    ReservationStatus.ACTIVE,
    ReservationStatus.CANCELLED,
    ReservationStatus.EXPIRED,
    ReservationStatus.NO_SHOW,
  ],
  [ReservationStatus.ACTIVE]: [
    ReservationStatus.COMPLETED,
    ReservationStatus.CANCELLED,
  ],
  [ReservationStatus.COMPLETED]: [],
  [ReservationStatus.CANCELLED]: [],
  [ReservationStatus.EXPIRED]: [],
  [ReservationStatus.NO_SHOW]: [],
};

export function assertReservationTransition(
  current: ReservationStatus,
  target: ReservationStatus,
): void {
  if (current === target) return;
  if (!transitions[current].includes(target)) {
    throw new ConflictException({
      code: 'INVALID_RESERVATION_STATE',
      message: `A reserva nao pode mudar de ${current} para ${target}.`,
    });
  }
}

export function isTerminalReservationStatus(status: ReservationStatus): boolean {
  return transitions[status].length === 0;
}

export const blockingReservationStatuses = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.ACTIVE,
] as const;
