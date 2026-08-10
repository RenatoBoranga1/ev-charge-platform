import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { environment } from '../../config/environment';
import { matchesActiveSecret } from '../../config/secrets/secrets-provider';
import { PrometheusMetricsService } from './prometheus-metrics.service';

export function isAuthorizedMetricsRequest(authorization: string | undefined): boolean {
  const secrets = environment.metricsAuthSecrets;
  if (!environment.metricsEnabled || !secrets) return false;
  const [scheme, candidate] = authorization?.split(' ') ?? [];
  return scheme === 'Bearer' && matchesActiveSecret(candidate, secrets);
}

@Injectable()
export class WorkerMetricsServer implements OnModuleInit, OnModuleDestroy {
  private server?: Server;

  constructor(private readonly metrics: PrometheusMetricsService) {}

  async onModuleInit(): Promise<void> {
    if (!environment.metricsEnabled || this.server) return;
    this.server = createServer(
      {
        headersTimeout: 5_000,
        keepAliveTimeout: 5_000,
        maxHeaderSize: 8 * 1024,
        requestTimeout: 5_000,
      },
      (request, response) => this.respond(request, response),
    );
    this.server.on('clientError', (_error, socket) => socket.destroy());
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(environment.outboxWorkerMetricsPort, '0.0.0.0', () => {
        this.server?.removeListener('error', reject);
        resolve();
      });
    });
  }

  async onModuleDestroy(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (!server) return;
    server.closeIdleConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  private respond(request: IncomingMessage, response: ServerResponse): void {
    response.setHeader('cache-control', 'no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    if (request.method !== 'GET' || request.url !== '/metrics') {
      response.writeHead(404).end();
      return;
    }
    if (!isAuthorizedMetricsRequest(request.headers.authorization)) {
      response.writeHead(401).end();
      return;
    }
    response
      .writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' })
      .end(this.metrics.render());
  }
}
