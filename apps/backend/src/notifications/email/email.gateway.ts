export interface NotificationEmail {
  body: string;
  subject: string;
  to: string;
}

export abstract class EmailGateway {
  abstract send(message: NotificationEmail): Promise<{ messageId: string }>;
}
