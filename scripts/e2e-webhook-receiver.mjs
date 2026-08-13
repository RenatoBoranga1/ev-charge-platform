import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

const port = Number(process.env.E2E_WEBHOOK_RECEIVER_PORT ?? 19090);
let secret;
let deliveryAttempts = 0;
let invalidSignatures = 0;
let validSignatures = 0;

function json(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

async function body(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 256 * 1024) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const server = createServer(async (request, response) => {
  try {
    if (request.method === 'POST' && request.url === '/configure') {
      const input = JSON.parse(await body(request));
      if (typeof input.secret !== 'string' || !input.secret.startsWith('solis_whsec_')) {
        return json(response, 400, { configured: false });
      }
      secret = input.secret;
      deliveryAttempts = 0;
      invalidSignatures = 0;
      validSignatures = 0;
      return json(response, 200, { configured: true });
    }
    if (request.method === 'GET' && request.url === '/stats') {
      return json(response, 200, {
        deliveryAttempts,
        invalidSignatures,
        validSignatures,
      });
    }
    if (request.method !== 'POST' || request.url !== '/solis' || !secret) {
      return json(response, 404, { accepted: false });
    }
    const rawBody = await body(request);
    deliveryAttempts += 1;
    const timestamp = request.headers['solis-webhook-timestamp'];
    const supplied = request.headers['solis-webhook-signature'];
    const expected = `v1=${createHmac('sha256', secret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex')}`;
    const valid =
      typeof supplied === 'string' &&
      supplied.length === expected.length &&
      timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
    if (!valid) {
      invalidSignatures += 1;
      return json(response, 401, { accepted: false });
    }
    validSignatures += 1;
    if (deliveryAttempts === 1) {
      return json(response, 503, { accepted: false, retry: true });
    }
    response.writeHead(204);
    response.end();
  } catch {
    json(response, 400, { accepted: false });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(JSON.stringify({ port, status: 'WEBHOOK_RECEIVER_READY' }));
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
