import { BadRequestException } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { environment } from '../config/environment';

export function isPrivateWebhookHost(hostname: string): boolean {
  const value = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (value === 'localhost' || value.endsWith('.localhost') || value.endsWith('.local')) {
    return true;
  }
  if (!isIP(value)) return false;
  if (value === '::1' || value === '0.0.0.0' || value.startsWith('fe80:')) return true;
  if (value.startsWith('fc') || value.startsWith('fd')) return true;
  const octets = value.split('.').map(Number);
  return (
    octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 169 && octets[1] === 254) ||
    (octets[0] === 172 && (octets[1] ?? 0) >= 16 && (octets[1] ?? 0) <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

export function validateWebhookUrl(raw: string): string {
  const url = new URL(raw.trim());
  if (url.username || url.password || url.hash) {
    throw new BadRequestException('A URL do webhook nao pode conter credenciais ou fragmento.');
  }
  const deployed = environment.nodeEnv === 'production' || environment.nodeEnv === 'staging';
  if (deployed && (url.protocol !== 'https:' || isPrivateWebhookHost(url.hostname))) {
    throw new BadRequestException(
      'Webhooks implantados exigem HTTPS e destino de rede publica.',
    );
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new BadRequestException('Protocolo de webhook nao suportado.');
  }
  return url.toString();
}

export async function assertWebhookDestinationSafe(raw: string): Promise<void> {
  const deployed = environment.nodeEnv === 'production' || environment.nodeEnv === 'staging';
  if (!deployed) return;
  const url = new URL(raw);
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateWebhookHost(address))) {
    throw new Error('WEBHOOK_DESTINATION_NOT_PUBLIC');
  }
}
