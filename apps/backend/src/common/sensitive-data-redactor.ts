const redacted = '[REDACTED]';
const maximumDepth = 8;
const maximumArrayItems = 50;
const maximumStringLength = 2_048;

function sensitiveKey(key: string): boolean {
  const normalized = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
  return /(?:authorization|cookie|password|passwd|secret|signature|token|apikey|privatekey|cardnumber|cardpan|cvv|cvc|pixpayload|pixqrcode|qrcode|rawbody|credential|idtag|^pan$)/.test(
    normalized,
  );
}

function redactString(value: string): string {
  return value
    .slice(0, maximumStringLength)
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9+/=._~-]+/gi, redacted)
    .replace(/\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, redacted)
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, redacted)
    .replace(
      /(["']?(?:password|passwd|secret|token|signature|cvv|cvc)["']?\s*[:=]\s*["']?)[^"',;\s}]+/gi,
      `$1${redacted}`,
    )
    .replace(
      /([?&](?:access_token|refresh_token|token|secret|signature|password)=)[^&#\s]+/gi,
      `$1${redacted}`,
    );
}

export class SensitiveDataRedactor {
  redact(value: unknown): unknown {
    return this.visit(value, undefined, 0, new WeakSet<object>());
  }

  private visit(
    value: unknown,
    key: string | undefined,
    depth: number,
    visited: WeakSet<object>,
  ): unknown {
    if (key && sensitiveKey(key)) return redacted;
    if (typeof value === 'string') return redactString(value);
    if (typeof value === 'bigint') return value.toString();
    if (
      value === null ||
      value === undefined ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }
    if (depth >= maximumDepth) return '[MAX_DEPTH]';
    if (value instanceof Date) return value.toISOString();
    if (value instanceof Error) {
      return {
        message: redactString(value.message),
        name: value.name,
        stack: value.stack ? redactString(value.stack) : undefined,
      };
    }
    if (typeof value === 'symbol') return value.description ?? '[SYMBOL]';
    if (typeof value === 'function') return `[FUNCTION:${value.name || 'anonymous'}]`;
    if (typeof value !== 'object') return '[UNSUPPORTED]';
    if (visited.has(value)) return '[CIRCULAR]';
    visited.add(value);
    if (Array.isArray(value)) {
      return value
        .slice(0, maximumArrayItems)
        .map((item) => this.visit(item, undefined, depth + 1, visited));
    }
    return Object.fromEntries(
      Object.entries(value).map(([property, item]) => [
        property,
        this.visit(item, property, depth + 1, visited),
      ]),
    );
  }
}

export const sensitiveDataRedactor = new SensitiveDataRedactor();
