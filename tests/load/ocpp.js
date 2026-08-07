import encoding from 'k6/encoding';
import ws from 'k6/ws';
import { check, fail } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const websocketUrl = __ENV.K6_WS_URL ?? 'ws://127.0.0.1:9000';
const identities = (__ENV.K6_OCPP_IDENTITIES ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
if (identities.length === 0) fail('K6_OCPP_IDENTITIES must contain prepared identities.');
const profile = __ENV.K6_PROFILE ?? 'smoke';
const maximumVus = Math.min(identities.length, 50);
const profiles = {
  smoke: { maxDuration: '15s', sessionMs: 0, vus: Math.min(maximumVus, 2) },
  baseline: { maxDuration: '75s', sessionMs: 60_000, vus: Math.min(maximumVus, 10) },
  load: { maxDuration: '195s', sessionMs: 180_000, vus: Math.min(maximumVus, 25) },
  stress: { maxDuration: '255s', sessionMs: 240_000, vus: maximumVus },
  soak: { maxDuration: '16m', sessionMs: 900_000, vus: Math.min(maximumVus, 10) },
};
const selected = profiles[profile];
if (!selected) fail(`Unknown K6_PROFILE ${profile}`);
const { maxDuration, sessionMs, vus } = selected;

export const options = {
  scenarios: {
    default: {
      executor: 'per-vu-iterations',
      iterations: 1,
      maxDuration,
      vus,
    },
  },
  thresholds: {
    checks: ['rate>0.99'],
    ocpp_call_latency_ms: ['p(95)<1500'],
    ocpp_protocol_errors: ['count==0'],
    ws_connecting: ['p(95)<1500'],
  },
};

const callLatency = new Trend('ocpp_call_latency_ms', true);
const protocolErrors = new Counter('ocpp_protocol_errors');

export default function () {
  const identity = identities[(__VU - 1) % identities.length];
  const password = __ENV.OCPP_DEMO_PASSWORD ?? 'solis-ocpp-demo';
  const authorization = `Basic ${encoding.b64encode(`${identity}:${password}`)}`;
  const pending = new Map();
  let sequence = 0;
  let stage = 'boot';
  let completed = false;
  let meterWh = 1000;

  const response = ws.connect(
    `${websocketUrl}/ocpp/${encodeURIComponent(identity)}`,
    {
      headers: {
        Authorization: authorization,
        'Sec-WebSocket-Protocol': 'ocpp1.6',
      },
      tags: { name: 'ocpp_connect' },
    },
    (socket) => {
      const send = (action, payload) => {
        const uniqueId = `${identity}-${__VU}-${__ITER}-${++sequence}`;
        pending.set(uniqueId, { action, sentAt: Date.now() });
        socket.send(JSON.stringify([2, uniqueId, action, payload]));
      };
      const sendMeterValue = () => {
        meterWh += 10;
        send('MeterValues', {
          connectorId: 1,
          meterValue: [
            {
              sampledValue: [
                {
                  measurand: 'Energy.Active.Import.Register',
                  unit: 'Wh',
                  value: String(meterWh),
                },
              ],
              timestamp: new Date().toISOString(),
            },
          ],
        });
      };
      const beginSteadyState = () => {
        completed = true;
        stage = 'steady';
        if (sessionMs === 0) {
          socket.close();
          return;
        }
        socket.setInterval(() => send('Heartbeat', {}), 5_000);
        socket.setInterval(sendMeterValue, 1_000);
        socket.setTimeout(() => socket.close(), sessionMs);
      };

      socket.on('open', () => {
        send('BootNotification', {
          chargePointModel: 'SolisLoad',
          chargePointVendor: 'SolarSolucoes',
          firmwareVersion: 'load-1',
        });
      });
      socket.on('message', (raw) => {
        const frame = JSON.parse(raw);
        if (frame[0] === 4) {
          protocolErrors.add(1);
          socket.close();
          return;
        }
        if (frame[0] !== 3) return;
        const call = pending.get(frame[1]);
        if (!call) return;
        pending.delete(frame[1]);
        callLatency.add(Date.now() - call.sentAt);
        if (stage === 'boot' && call.action === 'BootNotification') {
          stage = 'heartbeat';
          send('Heartbeat', {});
        } else if (stage === 'heartbeat' && call.action === 'Heartbeat') {
          stage = 'status';
          send('StatusNotification', {
            connectorId: 1,
            errorCode: 'NoError',
            status: 'Available',
            timestamp: new Date().toISOString(),
          });
        } else if (stage === 'status' && call.action === 'StatusNotification') {
          stage = 'meter';
          sendMeterValue();
        } else if (stage === 'meter' && call.action === 'MeterValues') {
          beginSteadyState();
        }
      });
      socket.setTimeout(() => {
        if (!completed) {
          protocolErrors.add(1);
          socket.close();
        }
      }, 10_000);
    },
  );

  check(response, {
    'OCPP websocket upgrades with ocpp1.6': (result) => result?.status === 101,
    'OCPP deterministic sequence completes': () => completed,
  });
}