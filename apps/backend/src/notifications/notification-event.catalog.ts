interface NotificationCopy {
  body: (payload: Record<string, unknown>) => string;
  title: string;
}

function textValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : fallback;
}

const fallback: NotificationCopy = {
  body: () => 'Ha uma nova atualizacao na sua conta Solis.',
  title: 'Atualizacao Solis',
};

const catalog: Record<string, NotificationCopy> = {
  AutoRechargeFailed: {
    body: () => 'Nao foi possivel concluir a recarga automatica da carteira.',
    title: 'Recarga automatica nao concluida',
  },
  ChargingSessionCharging: {
    body: () => 'Sua recarga foi iniciada e ja pode ser acompanhada pelo aplicativo.',
    title: 'Recarga iniciada',
  },
  ChargingSessionCompleted: {
    body: () => 'Sua sessao de recarga foi concluida.',
    title: 'Recarga concluida',
  },
  ChargingSessionInterrupted: {
    body: () => 'A conexao com o carregador foi interrompida. Sua sessao continua recuperavel.',
    title: 'Recarga interrompida',
  },
  PaymentApproved: {
    body: () => 'Seu pagamento foi confirmado.',
    title: 'Pagamento confirmado',
  },
  PaymentFailed: {
    body: () => 'Nao foi possivel concluir seu pagamento.',
    title: 'Pagamento nao aprovado',
  },
  ReceiptIssued: {
    body: (payload) =>
      `O recibo ${textValue(payload.receiptNumber, '')} esta disponivel.`.replace('  ', ' '),
    title: 'Recibo disponivel',
  },
  ReservationCancelled: {
    body: () => 'Sua reserva foi cancelada.',
    title: 'Reserva cancelada',
  },
  ReservationConfirmed: {
    body: (payload) =>
      `Reserva confirmada para ${textValue(payload.startsAt, 'o horario escolhido')}.`,
    title: 'Reserva confirmada',
  },
  ReservationReminder: {
    body: (payload) =>
      `Sua reserva comeca em breve, as ${textValue(payload.startsAt, 'horario agendado')}.`,
    title: 'Lembrete de reserva',
  },
  ReservationExpired: {
    body: () => 'A reserva expirou antes da confirmacao.',
    title: 'Reserva expirada',
  },
  ReservationNoShow: {
    body: () => 'O prazo de chegada da reserva terminou.',
    title: 'Reserva encerrada por ausencia',
  },
  SupportTicketCreated: {
    body: (payload) =>
      `Chamado ${textValue(payload.referenceCode)} recebido pela equipe Solis.`,
    title: 'Chamado aberto',
  },
  SupportTicketUpdated: {
    body: () => 'Seu chamado recebeu uma atualizacao.',
    title: 'Chamado atualizado',
  },
  RefundCompleted: {
    body: () => 'Seu reembolso foi concluido.',
    title: 'Reembolso concluido',
  },
  WalletCredited: {
    body: () => 'Um credito foi adicionado a sua carteira.',
    title: 'Carteira atualizada',
  },
};

export const notificationEventTypes = Object.freeze(Object.keys(catalog));

export function normalizeNotificationEvent(
  eventType: string,
  payload: Record<string, unknown>,
): string | null {
  if (eventType === 'ChargingSessionStateChanged') {
    if (payload.to === 'CHARGING') return 'ChargingSessionCharging';
    if (payload.to === 'COMPLETED') return 'ChargingSessionCompleted';
    if (payload.to === 'FAILED') return 'ChargingSessionInterrupted';
    return null;
  }
  if (eventType === 'ChargingSessionChargerDisconnected') {
    return 'ChargingSessionInterrupted';
  }
  if (eventType === 'PaymentCAPTURED') return 'PaymentApproved';
  if (eventType === 'PaymentFAILED') return 'PaymentFailed';
  return isNotifiableEvent(eventType) ? eventType : null;
}

export function notificationCopyFor(
  eventType: string,
  payload: Record<string, unknown>,
): { body: string; title: string } {
  const copy = catalog[eventType] ?? fallback;
  return { body: copy.body(payload), title: copy.title };
}

export function isNotifiableEvent(eventType: string): boolean {
  return eventType in catalog;
}
