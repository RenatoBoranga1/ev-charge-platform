import { JwtService } from '@nestjs/jwt';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';

import type { AuthUser } from '../auth/auth-user';
import { verifyAccessToken } from '../auth/access-token';
import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import { RuntimeStateService } from '../runtime/runtime-state.service';
import {
  chargingSessionInclude,
  type ChargingSessionMetrics,
  toChargingSessionMetrics,
} from './charging-session.presenter';
import {
  type ChargingRealtimeAudience,
  DistributedChargingRealtimeService,
} from './distributed-charging-realtime.service';

interface ChargingServerToClientEvents {
  'charging:error': (payload: { message: string }) => void;
  'charging:metrics': (payload: ChargingSessionMetrics) => void;
}

interface AuthenticatedSocketData {
  user?: AuthUser;
}

@WebSocketGateway({
  cors: { credentials: true, origin: environment.corsOrigins },
  namespace: '/charging',
  transports: ['websocket'],
})
export class ChargingRealtimeGateway implements OnModuleInit, OnModuleDestroy {
  @WebSocketServer()
  private server!: Namespace<
    Record<string, never>,
    ChargingServerToClientEvents,
    Record<string, never>,
    AuthenticatedSocketData
  >;
  private unsubscribeDistributed?: () => void;

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly runtime: RuntimeStateService,
    private readonly distributed: DistributedChargingRealtimeService,
  ) {}

  onModuleInit(): void {
    this.unsubscribeDistributed = this.distributed.subscribe((event) => {
      this.emit(event.metrics, event.audience);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeDistributed?.();
    this.unsubscribeDistributed = undefined;
    this.server?.disconnectSockets(true);
  }

  async handleConnection(
    client: Socket<
      Record<string, never>,
      ChargingServerToClientEvents,
      Record<string, never>,
      AuthenticatedSocketData
    >,
  ): Promise<void> {
    if (this.runtime.snapshot().phase === 'draining') {
      client.disconnect(true);
      return;
    }

    const token =
      typeof client.handshake.auth.token === 'string'
        ? client.handshake.auth.token
        : undefined;
    if (!token) {
      client.disconnect(true);
      return;
    }

    try {
      const principal = await verifyAccessToken(this.jwt, token);
      if (principal.principalType === 'SERVICE_ACCOUNT' || !('email' in principal)) {
        client.disconnect(true);
        return;
      }
      client.data.user = principal;
    } catch {
      client.disconnect(true);
    }
  }

  @SubscribeMessage('charging:subscribe')
  async subscribe(
    @ConnectedSocket()
    client: Socket<
      Record<string, never>,
      ChargingServerToClientEvents,
      Record<string, never>,
      AuthenticatedSocketData
    >,
    @MessageBody() payload: { sessionId?: string },
  ): Promise<void> {
    const user = client.data.user;
    if (!user || typeof payload.sessionId !== 'string') {
      client.disconnect(true);
      return;
    }

    const session = await this.prisma.chargingSession.findFirst({
      include: chargingSessionInclude,
      where: {
        deletedAt: null,
        id: payload.sessionId,
        userId: user.sub,
        station: { tenantId: user.tenantId },
      },
    });
    if (!session) {
      client.emit('charging:error', { message: 'Session not found.' });
      return;
    }

    await client.join(this.room(user.tenantId, user.sub, session.id));
    client.emit('charging:metrics', toChargingSessionMetrics(session));
  }

  publish(event: ChargingSessionMetrics, audience: ChargingRealtimeAudience): void {
    this.emit(event, audience);
    void this.distributed.publish(event, audience);
  }

  private emit(event: ChargingSessionMetrics, audience: ChargingRealtimeAudience): void {
    this.server
      ?.to(this.room(audience.tenantId, audience.userId, event.sessionId))
      .emit('charging:metrics', event);
  }

  private room(tenantId: string, userId: string, sessionId: string): string {
    return `tenant:${tenantId}:user:${userId}:charging-session:${sessionId}`;
  }
}
