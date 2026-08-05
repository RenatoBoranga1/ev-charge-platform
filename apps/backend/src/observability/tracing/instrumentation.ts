import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ConsoleSpanExporter, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base';

import { environment } from '../../config/environment';

let sdk: NodeSDK | undefined;
let initializationErrorName: string | undefined;

export function initializeTracing(): void {
  if (!environment.tracingEnabled || sdk) return;
  try {
    const traceExporter = environment.otelExporterOtlpTracesEndpoint
      ? new OTLPTraceExporter({ url: environment.otelExporterOtlpTracesEndpoint })
      : new ConsoleSpanExporter();
    sdk = new NodeSDK({
      instrumentations: [getNodeAutoInstrumentations()],
      sampler: new TraceIdRatioBasedSampler(environment.tracingSampleRatio),
      serviceName: environment.otelServiceName,
      traceExporter,
    });
    sdk.start();
  } catch (error) {
    sdk = undefined;
    initializationErrorName = error instanceof Error ? error.name : 'UnknownError';
  }
}

export function tracingInitializationError(): string | undefined {
  return initializationErrorName;
}

export async function shutdownTracing(): Promise<void> {
  const active = sdk;
  sdk = undefined;
  if (!active) return;
  try {
    await active.shutdown();
  } catch {
    // Telemetry export must never take down the domain during shutdown.
  }
}

initializeTracing();