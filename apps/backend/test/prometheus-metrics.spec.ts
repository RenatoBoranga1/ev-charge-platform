import {
  type ExecutionContext,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';

import { environment } from '../src/config/environment';
import { MetricsAuthGuard } from '../src/observability/metrics/metrics-auth.guard';
import { MetricsController } from '../src/observability/metrics/metrics.controller';
import { PrometheusMetricsService } from '../src/observability/metrics/prometheus-metrics.service';

describe('PrometheusMetricsService', () => {
  const originalEnabled = environment.metricsEnabled;
  let metrics: PrometheusMetricsService;

  beforeEach(() => {
    environment.metricsEnabled = true;
    metrics = new PrometheusMetricsService();
    metrics.onModuleInit();
  });

  afterEach(() => {
    metrics.onModuleDestroy();
    environment.metricsEnabled = originalEnabled;
  });

  it('renders counters, gauges and cumulative histograms in Prometheus format', () => {
    const labels = { method: 'GET', route: '/v1/stations/:id', status_class: '2xx' };
    metrics.increment('http_requests_total', labels, 2);
    metrics.observe('http_request_duration_seconds', 0.2, labels);
    metrics.setGauge('charging_sessions_active', 3);
    metrics.increment('admin_commands_total', {
      command: 'remote\n"start"\\command',
      result: 'success',
    });
    const output = metrics.render();

    expect(output).toContain('# TYPE http_requests_total counter');
    expect(output).toContain(
      'http_requests_total{method="GET",route="/v1/stations/:id",status_class="2xx"} 2',
    );
    expect(output).toContain(
      'http_request_duration_seconds_bucket{method="GET",route="/v1/stations/:id",status_class="2xx",le="0.25"} 1',
    );
    expect(output).toContain('http_request_duration_seconds_count');
    expect(output).toContain('charging_sessions_active 3');
    expect(output).toContain('process_uptime_seconds');
    expect(output).toContain('event_loop_lag_seconds');
    expect(output).toContain('command="remote\\n\\"start\\"\\\\command"');
  });

  it('normalizes HTTP and OCPP dimensions to bounded values', () => {
    metrics.recordHttp('connect', 'dynamic-route-without-leading-slash', 999, 0.1);
    metrics.recordOcppEvent('ocpp.connection.opened', {}, 1);
    metrics.recordOcppEvent('ocpp.call.processed', { action: 'CustomVendorAction', resultType: 4 }, 1);
    metrics.recordOcppEvent('ocpp.frame.rejected', {}, 1);
    metrics.recordOcppEvent('ocpp.command.sent', { action: 'RemoteStartTransaction' }, 1);
    metrics.recordOcppEvent('ocpp.connection.closed', {}, 0);
    const output = metrics.render();

    expect(output).toContain('method="OTHER",route="unmatched",status_class="unknown"');
    expect(output).toContain('ocpp_connections_total 1');
    expect(output).toContain('ocpp_disconnections_total 1');
    expect(output).toContain('ocpp_connected_charge_points 0');
    expect(output).toContain('action="Unknown",result="error"');
    expect(output).toContain('action="RemoteStartTransaction",result="sent"');
    expect(output).toContain('ocpp_invalid_messages_total 2');
  });

  it('rejects wrong metric types, unsafe labels and invalid values', () => {
    expect(() => metrics.increment('charging_sessions_active')).toThrow('is not a counter');
    expect(() => metrics.setGauge('http_requests_total', 1)).toThrow('is not a gauge');
    expect(() => metrics.observe('http_requests_total', 1)).toThrow('is not a histogram');
    expect(() => metrics.increment('http_requests_total', { userId: 'high-cardinality' })).toThrow(
      'Metric labels must be exactly',
    );
    expect(() =>
      metrics.increment('admin_logins_total', { result: 'x'.repeat(129) }),
    ).toThrow('must be bounded');
    expect(() => metrics.increment('ocpp_connections_total', {}, -1)).toThrow('non-negative');
    expect(() => metrics.setGauge('charging_sessions_active', Number.NaN)).toThrow('finite');
    expect(() =>
      metrics.observe(
        'http_request_duration_seconds',
        -1,
        { method: 'GET', route: '/health', status_class: '2xx' },
      ),
    ).toThrow('non-negative');
  });

  it('is a no-op when metrics are disabled and can reset samples', () => {
    metrics.increment('ocpp_connections_total');
    metrics.resetForTests();
    environment.metricsEnabled = false;
    metrics.increment('ocpp_connections_total');
    metrics.setGauge('charging_sessions_active', 1);
    metrics.observe(
      'http_request_duration_seconds',
      1,
      { method: 'GET', route: '/health', status_class: '2xx' },
    );
    metrics.onModuleInit();
    expect(metrics.render()).toBe('');
    metrics.onModuleDestroy();
    metrics.onModuleDestroy();
  });
});

describe('metrics endpoint protection', () => {
  const originalEnabled = environment.metricsEnabled;
  const originalSecrets = environment.metricsAuthSecrets;
  const secret = 'metrics-auth-secret-at-least-32-characters';

  function context(authorization?: string): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ header: () => authorization }),
      }),
    } as unknown as ExecutionContext;
  }

  beforeEach(() => {
    environment.metricsEnabled = true;
    environment.metricsAuthSecrets = {
      current: { keyId: 'current', value: secret },
      previous: {
        expiresAt: new Date('2099-01-01T00:00:00.000Z'),
        keyId: 'previous',
        value: 'previous-metrics-secret-at-least-32-characters',
      },
    };
  });

  afterEach(() => {
    environment.metricsEnabled = originalEnabled;
    environment.metricsAuthSecrets = originalSecrets;
  });

  it('accepts current and active previous secrets but rejects invalid credentials', () => {
    const guard = new MetricsAuthGuard();
    expect(guard.canActivate(context(`Bearer ${secret}`))).toBe(true);
    expect(
      guard.canActivate(context('Bearer previous-metrics-secret-at-least-32-characters')),
    ).toBe(true);
    expect(() => guard.canActivate(context('Bearer wrong'))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context('Basic wrong'))).toThrow(UnauthorizedException);
  });

  it('fails closed when metrics or their secret are unavailable', () => {
    const guard = new MetricsAuthGuard();
    environment.metricsEnabled = false;
    expect(() => guard.canActivate(context())).toThrow(NotFoundException);
    environment.metricsEnabled = true;
    environment.metricsAuthSecrets = undefined;
    expect(() => guard.canActivate(context())).toThrow(NotFoundException);
  });

  it('returns the registry through the Prometheus content type', () => {
    const metrics = { render: jest.fn().mockReturnValue('# metrics\n') };
    const type = jest.fn().mockReturnThis();
    const send = jest.fn();
    new MetricsController(metrics as never).scrape({ type, send } as unknown as Response);
    expect(type).toHaveBeenCalledWith('text/plain; version=0.0.4; charset=utf-8');
    expect(send).toHaveBeenCalledWith('# metrics\n');
  });
});