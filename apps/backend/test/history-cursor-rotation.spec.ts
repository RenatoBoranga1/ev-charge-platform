import { HistoryCursorCodec } from '../src/charging-history/history-cursor';
import { ChargingHistorySort } from '../src/charging-history/dto/charging-history-query.dto';
import type { RotatingSecret } from '../src/config/secrets/secrets-provider';

const cursor = {
  asOf: '2026-08-03T12:00:00.000Z',
  id: '11111111-1111-4111-8111-111111111111',
  sort: ChargingHistorySort.RECENT,
  value: '2026-08-02T12:00:00.000Z',
};

describe('HistoryCursorCodec secret rotation', () => {
  it('encodes with the current secret and accepts a valid previous secret', () => {
    const oldSecret: RotatingSecret = {
      current: { keyId: 'history-old', value: 'history-old-secret' },
    };
    const encoded = new HistoryCursorCodec(oldSecret).encode(cursor);
    const rotating: RotatingSecret = {
      current: { keyId: 'history-current', value: 'history-current-secret' },
      previous: {
        ...oldSecret.current,
        expiresAt: new Date('2099-01-01T00:00:00.000Z'),
      },
    };

    expect(new HistoryCursorCodec(rotating).decode(encoded, cursor.sort)).toEqual(cursor);
  });

  it('rejects an expired or unknown signing secret', () => {
    const encoded = new HistoryCursorCodec({
      current: { keyId: 'history-old', value: 'history-old-secret' },
    }).encode(cursor);
    const expired: RotatingSecret = {
      current: { keyId: 'history-current', value: 'history-current-secret' },
      previous: {
        expiresAt: new Date('2000-01-01T00:00:00.000Z'),
        keyId: 'history-old',
        value: 'history-old-secret',
      },
    };

    expect(() => new HistoryCursorCodec(expired).decode(encoded, cursor.sort)).toThrow(
      'Cursor invalido',
    );
    expect(() =>
      new HistoryCursorCodec({
        current: { keyId: 'unknown', value: 'unknown-secret' },
      }).decode(encoded, cursor.sort),
    ).toThrow('Cursor invalido');
  });
});
