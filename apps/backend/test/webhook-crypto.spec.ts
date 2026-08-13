import { createHmac } from 'node:crypto';

import { environment } from '../src/config/environment';
import { WebhookCryptoService } from '../src/webhooks/webhook-crypto.service';

describe('WebhookCryptoService', () => {
  const original = environment.webhookEncryptionSecrets;

  afterEach(() => {
    environment.webhookEncryptionSecrets = original;
  });

  it('encrypts secrets with AES-GCM and decrypts current and rotating previous keys', () => {
    const crypto = new WebhookCryptoService();
    environment.webhookEncryptionSecrets = {
      current: { keyId: 'key-a', value: 'webhook-encryption-key-a-at-least-32-characters' },
    };
    const secret = crypto.generate();
    const encrypted = crypto.encrypt(secret);
    expect(secret).toMatch(/^solis_whsec_/);
    expect(JSON.stringify(encrypted)).not.toContain(secret);
    expect(crypto.decrypt(encrypted)).toBe(secret);

    environment.webhookEncryptionSecrets = {
      current: { keyId: 'key-b', value: 'webhook-encryption-key-b-at-least-32-characters' },
      previous: {
        expiresAt: new Date('2099-01-01T00:00:00.000Z'),
        keyId: 'key-a',
        value: 'webhook-encryption-key-a-at-least-32-characters',
      },
    };
    expect(crypto.decrypt(encrypted)).toBe(secret);
  });

  it('fails closed for an unavailable or tampered key and produces valid signatures', () => {
    const crypto = new WebhookCryptoService();
    environment.webhookEncryptionSecrets = {
      current: { keyId: 'key-a', value: 'webhook-encryption-key-a-at-least-32-characters' },
    };
    const encrypted = crypto.encrypt('signing-secret');
    expect(createHmac('sha256', crypto.decrypt(encrypted)).update('123.body').digest('hex')).toHaveLength(64);
    expect(() => crypto.decrypt({ ...encrypted, secretTag: Buffer.alloc(16).toString('base64url') })).toThrow();
    environment.webhookEncryptionSecrets = {
      current: { keyId: 'key-b', value: 'webhook-encryption-key-b-at-least-32-characters' },
    };
    expect(() => crypto.decrypt(encrypted)).toThrow('encryption key is unavailable');
  });
});
