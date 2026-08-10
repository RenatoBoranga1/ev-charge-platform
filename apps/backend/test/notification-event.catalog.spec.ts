import {
  isNotifiableEvent,
  normalizeNotificationEvent,
  notificationCopyFor,
  notificationEventTypes,
} from '../src/notifications/notification-event.catalog';

describe('notification event catalog', () => {
  it('covers reservation, charging, payment, wallet and support domains', () => {
    expect(notificationEventTypes).toEqual(
      expect.arrayContaining([
        'ReservationConfirmed',
        'ChargingSessionCompleted',
        'PaymentApproved',
        'WalletCredited',
        'SupportTicketCreated',
      ]),
    );
  });

  it('normalizes state-based events without coupling their producers to notifications', () => {
    expect(
      normalizeNotificationEvent('ChargingSessionStateChanged', { to: 'CHARGING' }),
    ).toBe('ChargingSessionCharging');
    expect(
      normalizeNotificationEvent('ChargingSessionStateChanged', { to: 'AUTHORIZED' }),
    ).toBeNull();
    expect(normalizeNotificationEvent('PaymentCAPTURED', {})).toBe('PaymentApproved');
    expect(normalizeNotificationEvent('PaymentFAILED', {})).toBe('PaymentFailed');
  });

  it('renders bounded copy without templates supplied by the event', () => {
    expect(
      notificationCopyFor('ReservationConfirmed', {
        startsAt: '2026-08-12T12:00:00.000Z',
      }),
    ).toEqual({
      body: 'Reserva confirmada para 2026-08-12T12:00:00.000Z.',
      title: 'Reserva confirmada',
    });
  });

  it('ignores unknown events while keeping a safe fallback renderer', () => {
    expect(isNotifiableEvent('UnknownEvent')).toBe(false);
    expect(notificationCopyFor('UnknownEvent', {})).toEqual({
      body: 'Ha uma nova atualizacao na sua conta Solis.',
      title: 'Atualizacao Solis',
    });
  });
});
