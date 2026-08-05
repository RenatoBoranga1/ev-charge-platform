import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';

import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { environment } from '../../config/environment';
import { metricDefinitions, type MetricDefinition, type MetricName } from './metric-definitions';

interface ValueSample {
  labels: Record<string, string>;
  value: number;
}

interface HistogramSample extends ValueSample {
  buckets: number[];
  count: number;
  sum: number;
}

const histogramBuckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const ocppActions = new Set([
  'Authorize',
  'BootNotification',
  'Heartbeat',
  'MeterValues',
  'RemoteStartTransaction',
  'RemoteStopTransaction',
  'StartTransaction',
  'StatusNotification',
  'StopTransaction',
]);

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

@Injectable()
export class PrometheusMetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly values = new Map<MetricName, Map<string, ValueSample | HistogramSample>>();
  private eventLoopDelay?: IntervalHistogram;

  onModuleInit(): void {
    if (!environment.metricsEnabled || this.eventLoopDelay) return;
    this.eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
    this.eventLoopDelay.enable();
  }

  onModuleDestroy(): void {
    this.eventLoopDelay?.disable();
    this.eventLoopDelay = undefined;
  }

  increment(name: MetricName, labels: Record<string, string> = {}, amount = 1): void {
    if (!environment.metricsEnabled) return;
    const definition = this.definition(name, 'counter');
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Counter amount must be non-negative.');
    const sample = this.valueSample(name, definition, labels);
    sample.value += amount;
  }

  setGauge(name: MetricName, value: number, labels: Record<string, string> = {}): void {
    if (!environment.metricsEnabled) return;
    const definition = this.definition(name, 'gauge');
    if (!Number.isFinite(value)) throw new Error('Gauge value must be finite.');
    this.valueSample(name, definition, labels).value = value;
  }

  observe(name: MetricName, value: number, labels: Record<string, string> = {}): void {
    if (!environment.metricsEnabled) return;
    const definition = this.definition(name, 'histogram');
    if (!Number.isFinite(value) || value < 0) {
      throw new Error('Histogram observation must be non-negative.');
    }
    const sample = this.histogramSample(name, definition, labels);
    sample.count += 1;
    sample.sum += value;
    histogramBuckets.forEach((bucket, index) => {
      if (value <= bucket) sample.buckets[index] = (sample.buckets[index] ?? 0) + 1;
    });
  }

  recordHttp(method: string, route: string, statusCode: number, durationSeconds: number): void {
    const labels = {
      method: this.httpMethod(method),
      route: this.route(route),
      status_class: this.statusClass(statusCode),
    };
    this.increment('http_requests_total', labels);
    this.observe('http_request_duration_seconds', durationSeconds, labels);
    if (statusCode >= 400) this.increment('http_errors_total', labels);
  }

  recordOcppEvent(
    event: string,
    details: Record<string, unknown>,
    connectedChargePoints: number,
  ): void {
    const action = this.ocppAction(details.action);
    if (event === 'ocpp.connection.opened') {
      this.increment('ocpp_connections_total');
      this.setGauge('ocpp_connected_charge_points', connectedChargePoints);
    } else if (event === 'ocpp.connection.closed') {
      this.increment('ocpp_disconnections_total');
      this.setGauge('ocpp_connected_charge_points', connectedChargePoints);
    } else if (event === 'ocpp.call.processed') {
      const result = details.resultType === 4 ? 'error' : 'success';
      this.increment('ocpp_messages_total', { action, result });
      if (result === 'error') this.increment('ocpp_invalid_messages_total');
    } else if (event === 'ocpp.frame.rejected') {
      this.increment('ocpp_invalid_messages_total');
    } else if (event === 'ocpp.command.sent') {
      this.increment('ocpp_commands_total', { action, result: 'sent' });
    }
  }

  render(): string {
    if (!environment.metricsEnabled) return '';
    this.setGauge('process_uptime_seconds', process.uptime());
    const lag = this.eventLoopDelay?.mean;
    this.setGauge('event_loop_lag_seconds', lag && Number.isFinite(lag) ? lag / 1e9 : 0);
    const lines: string[] = [];
    for (const [name, definition] of Object.entries(metricDefinitions) as Array<
      [MetricName, MetricDefinition]
    >) {
      lines.push(`# HELP ${name} ${definition.help}`, `# TYPE ${name} ${definition.type}`);
      const samples = this.values.get(name);
      if (!samples) continue;
      for (const sample of samples.values()) {
        if (definition.type !== 'histogram') {
          lines.push(`${name}${this.labels(sample.labels)} ${sample.value}`);
          continue;
        }
        const histogram = sample as HistogramSample;
        histogramBuckets.forEach((bucket, index) => {
          lines.push(
            `${name}_bucket${this.labels({ ...sample.labels, le: String(bucket) })} ${histogram.buckets[index] ?? 0}`,
          );
        });
        lines.push(
          `${name}_bucket${this.labels({ ...sample.labels, le: '+Inf' })} ${histogram.count}`,
          `${name}_sum${this.labels(sample.labels)} ${histogram.sum}`,
          `${name}_count${this.labels(sample.labels)} ${histogram.count}`,
        );
      }
    }
    return `${lines.join('\n')}\n`;
  }

  resetForTests(): void {
    this.values.clear();
    this.eventLoopDelay?.reset();
  }

  private definition(name: MetricName, type: MetricDefinition['type']): MetricDefinition {
    const definition: MetricDefinition = metricDefinitions[name];
    if (definition.type !== type) throw new Error(`${name} is not a ${type}.`);
    return definition;
  }

  private valueSample(
    name: MetricName,
    definition: MetricDefinition,
    labels: Record<string, string>,
  ): ValueSample {
    const normalized = this.validatedLabels(definition, labels);
    const samples = this.samples(name);
    const key = JSON.stringify(definition.labels.map((label) => normalized[label]));
    const existing = samples.get(key);
    if (existing) return existing;
    const created: ValueSample = { labels: normalized, value: 0 };
    samples.set(key, created);
    return created;
  }

  private histogramSample(
    name: MetricName,
    definition: MetricDefinition,
    labels: Record<string, string>,
  ): HistogramSample {
    const sample = this.valueSample(name, definition, labels);
    if ('buckets' in sample) return sample as HistogramSample;
    const histogram: HistogramSample = {
      ...sample,
      buckets: histogramBuckets.map(() => 0),
      count: 0,
      sum: 0,
    };
    this.samples(name).set(
      JSON.stringify(definition.labels.map((label) => histogram.labels[label])),
      histogram,
    );
    return histogram;
  }

  private samples(name: MetricName): Map<string, ValueSample | HistogramSample> {
    const existing = this.values.get(name);
    if (existing) return existing;
    const created = new Map<string, ValueSample | HistogramSample>();
    this.values.set(name, created);
    return created;
  }

  private validatedLabels(
    definition: MetricDefinition,
    labels: Record<string, string>,
  ): Record<string, string> {
    const supplied = Object.keys(labels).sort();
    const expected = [...definition.labels].sort();
    if (JSON.stringify(supplied) !== JSON.stringify(expected)) {
      throw new Error(`Metric labels must be exactly: ${expected.join(', ') || '(none)'}.`);
    }
    for (const value of Object.values(labels)) {
      if (!value || value.length > 128) throw new Error('Metric label values must be bounded.');
    }
    return { ...labels };
  }

  private labels(labels: Record<string, string>): string {
    const entries = Object.entries(labels);
    if (entries.length === 0) return '';
    return `{${entries.map(([key, value]) => `${key}="${escapeLabel(value)}"`).join(',')}}`;
  }

  private httpMethod(method: string): string {
    const normalized = method.toUpperCase();
    return ['DELETE', 'GET', 'PATCH', 'POST', 'PUT'].includes(normalized) ? normalized : 'OTHER';
  }

  private route(route: string): string {
    return route.startsWith('/') && route.length <= 128 ? route : 'unmatched';
  }

  private statusClass(statusCode: number): string {
    const group = Math.floor(statusCode / 100);
    return group >= 1 && group <= 5 ? `${group}xx` : 'unknown';
  }

  private ocppAction(value: unknown): string {
    return typeof value === 'string' && ocppActions.has(value) ? value : 'Unknown';
  }
}

export const applicationMetrics = new PrometheusMetricsService();
