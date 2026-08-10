import { environment } from '../src/config/environment';
import { isAuthorizedMetricsRequest } from '../src/observability/metrics/worker-metrics-server';

describe('WorkerMetricsServer authorization', () => {
  const original = {
    metricsAuthSecrets: environment.metricsAuthSecrets,
    metricsEnabled: environment.metricsEnabled,
  };

  afterEach(() => {
    environment.metricsAuthSecrets = original.metricsAuthSecrets;
    environment.metricsEnabled = original.metricsEnabled;
  });

  it('accepts only the active bearer secret', () => {
    environment.metricsEnabled = true;
    environment.metricsAuthSecrets = {
      current: { keyId: 'current', value: 'current-secret' },
    };

    expect(isAuthorizedMetricsRequest('Bearer current-secret')).toBe(true);
    expect(isAuthorizedMetricsRequest('Basic current-secret')).toBe(false);
    expect(isAuthorizedMetricsRequest('Bearer wrong')).toBe(false);
    expect(isAuthorizedMetricsRequest(undefined)).toBe(false);
  });

  it('fails closed when metrics are disabled or unconfigured', () => {
    environment.metricsEnabled = false;
    expect(isAuthorizedMetricsRequest('Bearer current-secret')).toBe(false);
    environment.metricsEnabled = true;
    environment.metricsAuthSecrets = undefined;
    expect(isAuthorizedMetricsRequest('Bearer current-secret')).toBe(false);
  });
});
