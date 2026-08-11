import { Injectable } from '@nestjs/common';
import { createConnection, type Socket } from 'node:net';
import { randomUUID } from 'node:crypto';

import { EmailGateway, type NotificationEmail } from './email.gateway';

function boundedHeader(value: string): string {
  return value.replace(/[\r\n]/g, ' ').slice(0, 200);
}

function waitFor(socket: Socket, accepted: readonly number[]): Promise<string> {
  return new Promise((resolve, reject) => {
    let response = '';
    const timeout = setTimeout(() => reject(new Error('SMTP response timeout.')), 5_000);
    const cleanup = () => {
      clearTimeout(timeout);
      socket.off('data', onData);
      socket.off('error', onError);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onData = (data: Buffer) => {
      response += data.toString('utf8');
      const lines = response.split('\r\n').filter(Boolean);
      const last = lines.at(-1);
      if (!last || !/^\d{3} /.test(last)) return;
      const code = Number(last.slice(0, 3));
      cleanup();
      if (accepted.includes(code)) resolve(response);
      else reject(new Error(`SMTP rejected command with ${code}.`));
    };
    socket.on('data', onData);
    socket.once('error', onError);
  });
}

@Injectable()
export class SmtpEmailGateway extends EmailGateway {
  async send(message: NotificationEmail): Promise<{ messageId: string }> {
    const host = process.env.MAILPIT_HOST?.trim() || 'mailpit';
    const port = Number(process.env.MAILPIT_SMTP_PORT ?? '1025');
    const from = boundedHeader(process.env.NOTIFICATION_EMAIL_FROM ?? 'Solis <no-reply@solis.local>');
    const messageId = `${randomUUID()}@solis.local`;
    const socket = createConnection({ host, port });
    try {
      await waitFor(socket, [220]);
      socket.write('EHLO solis-backend\r\n');
      await waitFor(socket, [250]);
      socket.write(`MAIL FROM:<no-reply@solis.local>\r\n`);
      await waitFor(socket, [250]);
      socket.write(`RCPT TO:<${boundedHeader(message.to)}>\r\n`);
      await waitFor(socket, [250, 251]);
      socket.write('DATA\r\n');
      await waitFor(socket, [354]);
      const body = message.body.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
      socket.write(
        [
          `From: ${from}`,
          `To: ${boundedHeader(message.to)}`,
          `Subject: ${boundedHeader(message.subject)}`,
          `Message-ID: <${messageId}>`,
          'Content-Type: text/plain; charset=utf-8',
          '',
          body,
          '.',
          '',
        ].join('\r\n'),
      );
      await waitFor(socket, [250]);
      socket.write('QUIT\r\n');
      return { messageId };
    } finally {
      socket.destroy();
    }
  }
}
