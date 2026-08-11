import { ReservationStatus } from '@solis/database';

import {
  assertReservationTransition,
  blockingReservationStatuses,
  isTerminalReservationStatus,
} from '../src/reservations/domain/reservation-state-machine';

describe('reservation state machine', () => {
  it.each([
    [ReservationStatus.PENDING, ReservationStatus.CONFIRMED],
    [ReservationStatus.CONFIRMED, ReservationStatus.ACTIVE],
    [ReservationStatus.ACTIVE, ReservationStatus.COMPLETED],
    [ReservationStatus.PENDING, ReservationStatus.EXPIRED],
    [ReservationStatus.CONFIRMED, ReservationStatus.NO_SHOW],
    [ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED],
  ])('allows %s -> %s', (from, to) => {
    expect(() => assertReservationTransition(from, to)).not.toThrow();
  });

  it('is idempotent for repeated transitions', () => {
    expect(() =>
      assertReservationTransition(
        ReservationStatus.CONFIRMED,
        ReservationStatus.CONFIRMED,
      ),
    ).not.toThrow();
  });

  it('rejects invalid and terminal transitions', () => {
    expect(() =>
      assertReservationTransition(
        ReservationStatus.COMPLETED,
        ReservationStatus.ACTIVE,
      ),
    ).toThrow('A reserva nao pode mudar');
    expect(() =>
      assertReservationTransition(
        ReservationStatus.NO_SHOW,
        ReservationStatus.CONFIRMED,
      ),
    ).toThrow();
  });

  it('classifies blocking and terminal states', () => {
    expect(blockingReservationStatuses).toEqual([
      ReservationStatus.PENDING,
      ReservationStatus.CONFIRMED,
      ReservationStatus.ACTIVE,
    ]);
    expect(isTerminalReservationStatus(ReservationStatus.CANCELLED)).toBe(true);
    expect(isTerminalReservationStatus(ReservationStatus.CONFIRMED)).toBe(false);
  });
});
