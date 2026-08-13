import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';

import { environment } from '../config/environment';
import { secretVersionByKeyId } from '../config/secrets/secrets-provider';

export interface EncryptedWebhookSecret {
  secretCiphertext: string;
  secretIv: string;
  secretKeyId: string;
  secretTag: string;
}

function key(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

@Injectable()
export class WebhookCryptoService {
  generate(): string {
    return `solis_whsec_${randomBytes(36).toString('base64url')}`;
  }

  encrypt(secret: string): EncryptedWebhookSecret {
    const version = environment.webhookEncryptionSecrets.current;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key(version.value), iv);
    const ciphertext = Buffer.concat([
      cipher.update(secret, 'utf8'),
      cipher.final(),
    ]);
    return {
      secretCiphertext: ciphertext.toString('base64url'),
      secretIv: iv.toString('base64url'),
      secretKeyId: version.keyId,
      secretTag: cipher.getAuthTag().toString('base64url'),
    };
  }

  decrypt(input: EncryptedWebhookSecret): string {
    const version = secretVersionByKeyId(
      environment.webhookEncryptionSecrets,
      input.secretKeyId,
    );
    if (!version) throw new Error('Webhook secret encryption key is unavailable.');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key(version.value),
      Buffer.from(input.secretIv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(input.secretTag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(input.secretCiphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}
