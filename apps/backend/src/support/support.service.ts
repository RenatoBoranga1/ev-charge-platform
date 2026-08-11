import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  Prisma,
  SupportMessageAuthorType,
  SupportMessageVisibility,
  SupportTicketPriority,
  SupportTicketStatus,
} from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../database/prisma.service';
import { DomainEventPublisher } from '../outbox/domain-event-publisher';
import type { AdminUpdateSupportTicketDto } from './dto/admin-update-support-ticket.dto';
import type { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import {
  supportTicketInclude,
  type SupportTicketRecord,
  toSupportTicketDto,
} from './support.presenter';

const statusTransitions: Record<SupportTicketStatus, readonly SupportTicketStatus[]> = {
  OPEN: ['IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['WAITING_CUSTOMER', 'RESOLVED', 'CLOSED'],
  WAITING_CUSTOMER: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  RESOLVED: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: [],
};

const slaHours: Record<
  SupportTicketPriority,
  { firstResponse: number; resolution: number }
> = {
  LOW: { firstResponse: 24, resolution: 72 },
  NORMAL: { firstResponse: 8, resolution: 48 },
  HIGH: { firstResponse: 2, resolution: 16 },
  URGENT: { firstResponse: 0.5, resolution: 4 },
};

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: DomainEventPublisher,
  ) {}

  async create(input: CreateSupportTicketDto, user: AuthUser, correlationId: string) {
    await this.validateReferences(input, user);
    const priority = input.priority ?? SupportTicketPriority.NORMAL;
    const now = new Date();
    const ticket = await this.createWithUniqueReference(
      input,
      user,
      priority,
      now,
      correlationId,
    );
    return toSupportTicketDto(ticket, false);
  }

  async listForDriver(user: AuthUser) {
    const tickets = await this.prisma.supportTicket.findMany({
      include: supportTicketInclude,
      orderBy: { updatedAt: 'desc' },
      where: { deletedAt: null, requesterId: user.sub, tenantId: user.tenantId },
    });
    return tickets.map((ticket) => toSupportTicketDto(ticket, false));
  }

  async getForDriver(ticketId: string, user: AuthUser) {
    return toSupportTicketDto(await this.requireDriverTicket(ticketId, user), false);
  }

  async addDriverMessage(
    ticketId: string,
    body: string,
    user: AuthUser,
    correlationId: string,
  ) {
    const ticket = await this.prisma.$transaction(async (tx) => {
      const current = await this.findDriverTicket(tx, ticketId, user);
      if (!current) throw new NotFoundException('Chamado nao encontrado.');
      if (current.status === SupportTicketStatus.CLOSED) {
        throw new ConflictException('O chamado esta fechado.');
      }
      const target =
        current.status === SupportTicketStatus.WAITING_CUSTOMER ||
        current.status === SupportTicketStatus.RESOLVED
          ? SupportTicketStatus.IN_PROGRESS
          : current.status;
      await tx.supportMessage.create({
        data: {
          authorType: SupportMessageAuthorType.DRIVER,
          authorUserId: user.sub,
          body: body.trim(),
          tenantId: user.tenantId,
          ticketId,
          visibility: SupportMessageVisibility.PUBLIC,
        },
      });
      await tx.supportTicket.update({
        data: {
          lastMessageAt: new Date(),
          status: target,
          version: { increment: 1 },
        },
        where: { id: ticketId },
      });
      await this.recordEvent(
        tx,
        current,
        'SupportTicketUpdated',
        user,
        correlationId,
        target,
      );
      return tx.supportTicket.findUniqueOrThrow({
        include: supportTicketInclude,
        where: { id: ticketId },
      });
    });
    return toSupportTicketDto(ticket, false);
  }

  async closeForDriver(
    ticketId: string,
    version: number,
    user: AuthUser,
    correlationId: string,
  ) {
    const ticket = await this.prisma.$transaction(async (tx) => {
      const current = await this.findDriverTicket(tx, ticketId, user);
      if (!current) throw new NotFoundException('Chamado nao encontrado.');
      if (current.status === SupportTicketStatus.CLOSED) return current;
      this.assertTransition(current.status, SupportTicketStatus.CLOSED);
      const changed = await tx.supportTicket.updateMany({
        data: {
          closedAt: new Date(),
          status: SupportTicketStatus.CLOSED,
          version: { increment: 1 },
        },
        where: { id: ticketId, version },
      });
      if (changed.count !== 1) this.optimisticConflict();
      await this.recordEvent(
        tx,
        current,
        'SupportTicketUpdated',
        user,
        correlationId,
        SupportTicketStatus.CLOSED,
      );
      return tx.supportTicket.findUniqueOrThrow({
        include: supportTicketInclude,
        where: { id: ticketId },
      });
    });
    return toSupportTicketDto(ticket, false);
  }

  async listForAdmin(tenantId: string) {
    const tickets = await this.prisma.supportTicket.findMany({
      include: supportTicketInclude,
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
      where: { deletedAt: null, tenantId },
    });
    return tickets.map((ticket) => toSupportTicketDto(ticket, true));
  }

  async getForAdmin(ticketId: string, tenantId: string) {
    return toSupportTicketDto(await this.requireAdminTicket(ticketId, tenantId), true);
  }

  async updateForAdmin(
    ticketId: string,
    input: AdminUpdateSupportTicketDto,
    user: AuthUser,
    correlationId: string,
  ) {
    const ticket = await this.prisma.$transaction(async (tx) => {
      const current = await tx.supportTicket.findFirst({
        include: supportTicketInclude,
        where: { deletedAt: null, id: ticketId, tenantId: user.tenantId },
      });
      if (!current) throw new NotFoundException('Chamado nao encontrado.');
      if (input.status) this.assertTransition(current.status, input.status);
      if (input.assignedToUserId) {
        const membership = await tx.operatorMembership.findFirst({
          select: { id: true },
          where: {
            deletedAt: null,
            status: 'ACTIVE',
            tenantId: user.tenantId,
            userId: input.assignedToUserId,
          },
        });
        if (!membership) throw new NotFoundException('Operador nao encontrado.');
      }
      const now = new Date();
      const changed = await tx.supportTicket.updateMany({
        data: {
          ...(input.assignedToUserId
            ? { assignedToUserId: input.assignedToUserId }
            : {}),
          ...(input.priority ? { priority: input.priority } : {}),
          ...(input.status
            ? {
                status: input.status,
                ...(input.status === SupportTicketStatus.RESOLVED
                  ? { resolvedAt: now }
                  : {}),
                ...(input.status === SupportTicketStatus.CLOSED
                  ? { closedAt: now }
                  : {}),
              }
            : {}),
          version: { increment: 1 },
        },
        where: { id: ticketId, version: input.version },
      });
      if (changed.count !== 1) this.optimisticConflict();
      await this.recordEvent(
        tx,
        current,
        'SupportTicketUpdated',
        user,
        correlationId,
        input.status ?? current.status,
      );
      return tx.supportTicket.findUniqueOrThrow({
        include: supportTicketInclude,
        where: { id: ticketId },
      });
    });
    return toSupportTicketDto(ticket, true);
  }

  async addAdminMessage(
    ticketId: string,
    body: string,
    internal: boolean,
    user: AuthUser,
    correlationId: string,
  ) {
    const ticket = await this.prisma.$transaction(async (tx) => {
      const current = await tx.supportTicket.findFirst({
        include: supportTicketInclude,
        where: { deletedAt: null, id: ticketId, tenantId: user.tenantId },
      });
      if (!current) throw new NotFoundException('Chamado nao encontrado.');
      if (current.status === SupportTicketStatus.CLOSED) {
        throw new ConflictException('O chamado esta fechado.');
      }
      const now = new Date();
      await tx.supportMessage.create({
        data: {
          authorType: SupportMessageAuthorType.OPERATOR,
          authorUserId: user.sub,
          body: body.trim(),
          tenantId: user.tenantId,
          ticketId,
          visibility: internal
            ? SupportMessageVisibility.INTERNAL
            : SupportMessageVisibility.PUBLIC,
        },
      });
      await tx.supportTicket.update({
        data: {
          ...(!internal
            ? {
                firstRespondedAt: current.firstRespondedAt ?? now,
                status: SupportTicketStatus.WAITING_CUSTOMER,
              }
            : {}),
          lastMessageAt: now,
          version: { increment: 1 },
        },
        where: { id: ticketId },
      });
      await this.recordEvent(
        tx,
        current,
        'SupportTicketUpdated',
        user,
        correlationId,
        internal ? current.status : SupportTicketStatus.WAITING_CUSTOMER,
      );
      return tx.supportTicket.findUniqueOrThrow({
        include: supportTicketInclude,
        where: { id: ticketId },
      });
    });
    return toSupportTicketDto(ticket, true);
  }

  private async createWithUniqueReference(
    input: CreateSupportTicketDto,
    user: AuthUser,
    priority: SupportTicketPriority,
    now: Date,
    correlationId: string,
  ): Promise<SupportTicketRecord> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const sla = slaHours[priority];
          const ticket = await tx.supportTicket.create({
            data: {
              category: input.category,
              chargingSessionId: input.chargingSessionId,
              priority,
              referenceCode: this.referenceCode(now),
              requesterId: user.sub,
              slaFirstResponseAt: new Date(now.getTime() + sla.firstResponse * 3_600_000),
              slaResolutionAt: new Date(now.getTime() + sla.resolution * 3_600_000),
              stationId: input.stationId,
              subject: input.subject.trim(),
              tenantId: user.tenantId,
              messages: {
                create: {
                  authorType: SupportMessageAuthorType.DRIVER,
                  authorUserId: user.sub,
                  body: input.message.trim(),
                  tenantId: user.tenantId,
                  visibility: SupportMessageVisibility.PUBLIC,
                },
              },
            },
            include: supportTicketInclude,
          });
          await this.recordEvent(tx, ticket, 'SupportTicketCreated', user, correlationId);
          return ticket;
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new ConflictException('Nao foi possivel gerar o codigo do chamado.');
  }

  private async validateReferences(input: CreateSupportTicketDto, user: AuthUser) {
    if (input.stationId) {
      const station = await this.prisma.station.findFirst({
        select: { id: true },
        where: { deletedAt: null, id: input.stationId, tenantId: user.tenantId },
      });
      if (!station) throw new NotFoundException('Estacao nao encontrada.');
    }
    if (input.chargingSessionId) {
      const session = await this.prisma.chargingSession.findFirst({
        select: { id: true, stationId: true },
        where: {
          deletedAt: null,
          id: input.chargingSessionId,
          userId: user.sub,
        },
      });
      if (!session) throw new NotFoundException('Sessao nao encontrada.');
      if (input.stationId && input.stationId !== session.stationId) {
        throw new ConflictException('A estacao nao corresponde a sessao informada.');
      }
    }
  }

  private findDriverTicket(
    tx: Prisma.TransactionClient,
    ticketId: string,
    user: AuthUser,
  ) {
    return tx.supportTicket.findFirst({
      include: supportTicketInclude,
      where: {
        deletedAt: null,
        id: ticketId,
        requesterId: user.sub,
        tenantId: user.tenantId,
      },
    });
  }

  private async requireDriverTicket(ticketId: string, user: AuthUser) {
    const ticket = await this.findDriverTicket(this.prisma, ticketId, user);
    if (!ticket) throw new NotFoundException('Chamado nao encontrado.');
    return ticket;
  }

  private async requireAdminTicket(ticketId: string, tenantId: string) {
    const ticket = await this.prisma.supportTicket.findFirst({
      include: supportTicketInclude,
      where: { deletedAt: null, id: ticketId, tenantId },
    });
    if (!ticket) throw new NotFoundException('Chamado nao encontrado.');
    return ticket;
  }

  private assertTransition(current: SupportTicketStatus, target: SupportTicketStatus) {
    if (current === target) return;
    if (!statusTransitions[current].includes(target)) {
      throw new ConflictException({
        code: 'INVALID_SUPPORT_TICKET_STATE',
        message: `O chamado nao pode mudar de ${current} para ${target}.`,
      });
    }
  }

  private optimisticConflict(): never {
    throw new ConflictException({
      code: 'OPTIMISTIC_LOCK_CONFLICT',
      message: 'O chamado foi alterado por outro operador.',
    });
  }

  private referenceCode(now: Date): string {
    return `SOL-${now.getUTCFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  private async recordEvent(
    tx: Prisma.TransactionClient,
    ticket: { id: string; referenceCode: string; requesterId: string; status: SupportTicketStatus },
    eventType: string,
    user: AuthUser,
    correlationId: string,
    status = ticket.status,
  ) {
    await tx.auditLog.create({
      data: {
        action: eventType.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase(),
        after: { status },
        correlationId,
        entityId: ticket.id,
        entityType: 'SupportTicket',
        tenantId: user.tenantId,
        userId: user.sub,
      },
    });
    await this.outbox.publish(
      {
        aggregateId: ticket.id,
        aggregateType: 'SupportTicket',
        correlationId,
        eventType,
        payload: {
          referenceCode: ticket.referenceCode,
          status,
          userId: ticket.requesterId,
        },
        tenantId: user.tenantId,
      },
      tx,
    );
  }
}
