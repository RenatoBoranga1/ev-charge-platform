import { createMockApiClients } from '@/api/mock-api';
import { createRestApiClients } from '@/api/rest-api';
import { tokenStorage } from '@/auth/token-storage';
import { defaultStationFilters } from '@/utils/station-filters';

jest.mock('@/auth/token-storage', () => ({
  tokenStorage: {
    clearTokens: jest.fn(),
    getAccessToken: jest.fn(),
    getRefreshToken: jest.fn(),
    setTokens: jest.fn(),
  },
}));
jest.mock('@/logging/AppLogger', () => ({
  AppLogger: { error: jest.fn(), warn: jest.fn() },
}));

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: jest.fn().mockResolvedValue(body === undefined ? '' : JSON.stringify(body)),
  } as unknown as Response;
}

describe('Phase 8 REST clients', () => {
  const fetchMock = jest.fn();
  const api = createRestApiClients('http://localhost:8000/');

  beforeEach(() => {
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
    jest.mocked(tokenStorage.getAccessToken).mockResolvedValue('access-token');
  });

  it('sends reservation idempotency and notification preference contracts', async () => {
    fetchMock
      .mockResolvedValueOnce(response({ id: 'reservation-1', status: 'CONFIRMED' }, 201))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response({ id: 'reservation-1', status: 'CANCELLED' }))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response({ count: 2 }))
      .mockResolvedValueOnce(response(undefined))
      .mockResolvedValueOnce(response(undefined))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response({ eventType: 'ReservationConfirmed', version: 2 }));

    await api.reservations.create({
      connectorId: 'connector-1',
      endsAt: '2026-08-20T11:00:00.000Z',
      idempotencyKey: 'reservation-key',
      startsAt: '2026-08-20T10:00:00.000Z',
    });
    await api.reservations.list();
    await api.reservations.cancel('reservation-1', 1, 'cancel-key', 'Mudanca de plano');
    await api.notifications.list(true);
    await expect(api.notifications.unreadCount()).resolves.toBe(2);
    await api.notifications.markRead('notification-1');
    await api.notifications.markAllRead();
    await api.notifications.preferences();
    await api.notifications.updatePreference('Reservation Confirmed', {
      emailEnabled: false,
      inAppEnabled: true,
      pushEnabled: false,
      version: 1,
    });

    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Idempotency-Key')).toBe(
      'reservation-key',
    );
    expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get('Idempotency-Key')).toBe(
      'cancel-key',
    );
    expect(fetchMock.mock.calls[3]?.[0]).toContain('unreadOnly=true');
    expect(fetchMock.mock.calls[8]?.[0]).toContain('Reservation%20Confirmed');
  });

  it('uses driver-scoped support routes for the full conversation', async () => {
    const ticket = { id: 'ticket-1', messages: [], status: 'OPEN', version: 1 };
    fetchMock
      .mockResolvedValueOnce(response(ticket, 201))
      .mockResolvedValueOnce(response([ticket]))
      .mockResolvedValueOnce(response(ticket))
      .mockResolvedValueOnce(response({ ...ticket, status: 'IN_PROGRESS', version: 2 }))
      .mockResolvedValueOnce(response({ ...ticket, status: 'CLOSED', version: 3 }));

    await api.support.create({
      category: 'CHARGING',
      message: 'O conector nao iniciou.',
      subject: 'Falha na recarga',
    });
    await api.support.list();
    await api.support.get('ticket-1');
    await api.support.addMessage('ticket-1', 'Ainda preciso de ajuda.');
    await api.support.close('ticket-1', 2);

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      'http://localhost:8000/v1/support/tickets',
      'http://localhost:8000/v1/support/tickets',
      'http://localhost:8000/v1/support/tickets/ticket-1',
      'http://localhost:8000/v1/support/tickets/ticket-1/messages',
      'http://localhost:8000/v1/support/tickets/ticket-1/close',
    ]);
  });
});

describe('Phase 8 mock clients', () => {
  it('keeps reservation, notification and support flows functional offline', async () => {
    const api = createMockApiClients();
    const station = (
      await api.stations.getNearby(defaultStationFilters, {
        latitude: -23.55,
        longitude: -46.63,
      })
    )[0];
    const connector = station?.connectors.find((item) => item.status === 'AVAILABLE');
    expect(connector).toBeDefined();
    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const reservation = await api.reservations.create({
      connectorId: connector!.id,
      endsAt: new Date(new Date(startsAt).getTime() + 3_600_000).toISOString(),
      idempotencyKey: 'mock-key',
      startsAt,
    });
    await expect(api.reservations.cancel(reservation.id, 1, 'cancel-key')).resolves.toMatchObject({
      status: 'CANCELLED',
      version: 2,
    });

    const unread = await api.notifications.list(true);
    await api.notifications.markRead(unread[0]!.id);
    await api.notifications.markAllRead();
    expect(await api.notifications.unreadCount()).toBe(0);
    expect(await api.notifications.preferences()).toHaveLength(1);
    await expect(
      api.notifications.updatePreference('ReservationConfirmed', {
        emailEnabled: false,
        inAppEnabled: true,
        pushEnabled: false,
        version: 0,
      }),
    ).resolves.toMatchObject({ version: 1 });

    const ticket = await api.support.create({
      category: 'RESERVATION',
      message: 'Preciso alterar o horario.',
      subject: 'Ajuda com reserva',
    });
    expect(await api.support.list()).toContainEqual(ticket);
    const replied = await api.support.addMessage(ticket.id, 'Mensagem adicional.');
    expect(replied.messages).toHaveLength(2);
    await expect(api.support.close(ticket.id, replied.version)).resolves.toMatchObject({
      status: 'CLOSED',
    });
  });
});
