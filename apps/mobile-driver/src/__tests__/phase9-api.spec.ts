import { createMockApiClients } from '@/api/mock-api';
import { createRestApiClients } from '@/api/rest-api';
import { tokenStorage } from '@/auth/token-storage';
import { defaultStationFilters } from '@/utils/station-filters';

jest.mock('@/auth/token-storage', () => ({
  tokenStorage: { clearTokens: jest.fn(), getAccessToken: jest.fn(), getRefreshToken: jest.fn(), setTokens: jest.fn() },
}));
jest.mock('@/logging/AppLogger', () => ({ AppLogger: { error: jest.fn(), warn: jest.fn() } }));

const response = (body: unknown): Response => ({
  ok: true,
  status: 200,
  text: jest.fn().mockResolvedValue(JSON.stringify(body)),
}) as unknown as Response;

describe('Phase 9 smart API clients', () => {
  it('uses authenticated, explicit REST contracts without mock fallback', async () => {
    jest.mocked(tokenStorage.getAccessToken).mockResolvedValue('access');
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(response({ eventId: 'event-1', recommendations: [] }))
      .mockResolvedValueOnce(response({ id: 'event-1' }))
      .mockResolvedValueOnce(response({ id: 'prediction-1' }))
      .mockResolvedValueOnce(response({ recordVersion: 1 }))
      .mockResolvedValueOnce(response({ recordVersion: 2 }))
      .mockResolvedValueOnce(response({ intent: 'vehicles', message: 'ok', source: 'allowlisted-tools' }));
    globalThis.fetch = fetchMock;
    const api = createRestApiClients('http://localhost:8000');
    await api.smart.recommendations(defaultStationFilters, { latitude: -23.55, longitude: -46.63 }, 'vehicle-1');
    await api.smart.feedback('event-1', 'SELECTED', 'station-1');
    await api.smart.createPrediction({ connectorId: 'connector-1', initialSoc: 20, targetSoc: 80, vehicleId: 'vehicle-1' });
    await api.smart.preferences();
    await api.smart.updatePreferences({ personalizationEnabled: false, recordVersion: 1 });
    await api.smart.assistant('Meus veículos');

    expect(fetchMock.mock.calls[0]?.[0]).toContain('/v1/smart/recommendations?');
    expect(fetchMock.mock.calls[1]?.[0]).toContain('/feedback');
    expect(fetchMock.mock.calls[2]?.[0]).toContain('/v1/smart/predictions');
    expect(fetchMock.mock.calls[5]?.[0]).toContain('/v1/smart/assistant/messages');
  });

  it('keeps the complete deterministic mock flow available offline', async () => {
    const api = createMockApiClients();
    const recommendations = await api.smart.recommendations(defaultStationFilters, { latitude: -23.55, longitude: -46.63 });
    expect(recommendations.recommendations[0]?.explanation).not.toHaveLength(0);
    const preferences = await api.smart.preferences();
    await expect(api.smart.updatePreferences({ personalizationEnabled: false, recordVersion: preferences.recordVersion })).resolves.toMatchObject({ personalizationEnabled: false });
    await expect(api.smart.assistant('Qual estação?')).resolves.toMatchObject({ intent: 'recommendations', source: 'allowlisted-tools' });
  });
});
