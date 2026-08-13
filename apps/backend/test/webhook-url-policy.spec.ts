import { BadRequestException } from '@nestjs/common';

import { environment } from '../src/config/environment';
import {
  isPrivateWebhookHost,
  validateWebhookUrl,
} from '../src/webhooks/webhook-url.policy';

describe('webhook URL policy', () => {
  const originalNodeEnv = environment.nodeEnv;
  afterEach(() => {
    environment.nodeEnv = originalNodeEnv;
  });

  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.10', '::1', 'localhost'])(
    'recognizes private destination %s',
    (host) => expect(isPrivateWebhookHost(host)).toBe(true),
  );

  it('allows local HTTP only in local environments', () => {
    environment.nodeEnv = 'test';
    expect(validateWebhookUrl('http://localhost:9000/webhook')).toBe('http://localhost:9000/webhook');
    environment.nodeEnv = 'production';
    expect(() => validateWebhookUrl('http://localhost:9000/webhook')).toThrow(BadRequestException);
    expect(() => validateWebhookUrl('https://user:pass@example.com/hook')).toThrow(BadRequestException);
    expect(validateWebhookUrl('https://hooks.example.com/solis')).toBe('https://hooks.example.com/solis');
  });
});
