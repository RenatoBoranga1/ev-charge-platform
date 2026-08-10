import type { Prisma } from '@solis/database';

export const supportTicketInclude = {
  assignedTo: { select: { email: true, id: true, name: true } },
  chargingSession: { select: { id: true, status: true } },
  messages: {
    include: { author: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' as const },
    where: { deletedAt: null },
  },
  requester: { select: { email: true, id: true, name: true } },
  station: { select: { id: true, name: true } },
} satisfies Prisma.SupportTicketInclude;

export type SupportTicketRecord = Prisma.SupportTicketGetPayload<{
  include: typeof supportTicketInclude;
}>;

export function toSupportTicketDto(
  ticket: SupportTicketRecord,
  includeInternal: boolean,
) {
  return {
    assignedTo: ticket.assignedTo,
    category: ticket.category,
    chargingSession: ticket.chargingSession,
    closedAt: ticket.closedAt?.toISOString() ?? null,
    createdAt: ticket.createdAt.toISOString(),
    firstRespondedAt: ticket.firstRespondedAt?.toISOString() ?? null,
    id: ticket.id,
    lastMessageAt: ticket.lastMessageAt.toISOString(),
    messages: ticket.messages
      .filter((message) => includeInternal || message.visibility === 'PUBLIC')
      .map((message) => ({
        author: message.author,
        authorType: message.authorType,
        body: message.body,
        createdAt: message.createdAt.toISOString(),
        id: message.id,
        visibility: message.visibility,
      })),
    priority: ticket.priority,
    referenceCode: ticket.referenceCode,
    requester: ticket.requester,
    resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
    sla: {
      firstResponseAt: ticket.slaFirstResponseAt.toISOString(),
      firstResponseBreached:
        !ticket.firstRespondedAt && ticket.slaFirstResponseAt < new Date(),
      resolutionAt: ticket.slaResolutionAt.toISOString(),
      resolutionBreached:
        !ticket.resolvedAt && ticket.slaResolutionAt < new Date(),
    },
    station: ticket.station,
    status: ticket.status,
    subject: ticket.subject,
    updatedAt: ticket.updatedAt.toISOString(),
    version: ticket.version,
  };
}
