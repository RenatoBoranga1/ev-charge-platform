import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as argon2 from 'argon2';
import {
  ChargerProtocol,
  ConnectorStatus,
  CurrentType,
  PlugType,
  Prisma,
  PrismaClient,
  StationStatus,
} from '@prisma/client';

const prisma = new PrismaClient();
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const manifestPath = resolve(root, '.local/load/ocpp-fixtures.json');
const tenantId = '20202020-2020-4020-8020-202020202020';
const operatorId = '10101010-1010-4010-8010-101010101010';

function fixtureId(prefix: string, index: number): string {
  return `${prefix}000000-0000-4000-8000-${index.toString().padStart(12, '0')}`;
}

function countFromEnvironment(): number {
  const value = Number(process.env.OCPP_LOAD_CHARGE_POINTS ?? '10');
  if (!Number.isInteger(value) || value < 2 || value > 50) {
    throw new Error('OCPP_LOAD_CHARGE_POINTS must be an integer from 2 to 50.');
  }
  return value;
}

function assertLocalDatabase(): void {
  if (!process.argv.includes('--confirm-local')) {
    throw new Error('Refusing load fixtures without the explicit --confirm-local flag.');
  }
  if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging') {
    throw new Error('Load fixtures are forbidden in deployed environments.');
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const hostname = new URL(databaseUrl).hostname;
  if (!['localhost', '127.0.0.1', '::1', 'postgres'].includes(hostname)) {
    throw new Error(`Load fixtures require a local database host, received ${hostname}.`);
  }
}

function records(count: number) {
  return Array.from({ length: count }, (_, offset) => {
    const index = offset + 1;
    const suffix = index.toString().padStart(3, '0');
    return {
      chargePointId: fixtureId('72', index),
      connectorId: fixtureId('74', index),
      evseId: fixtureId('73', index),
      identity: `SOLIS-OCPP-LOAD-${suffix}`,
      index,
      stationId: fixtureId('71', index),
    };
  });
}

async function prepare(): Promise<void> {
  const fixtures = records(countFromEnvironment());
  const secretHash = await argon2.hash(
    process.env.OCPP_DEMO_PASSWORD ?? 'solis-ocpp-demo',
  );
  for (const fixture of fixtures) {
    const suffix = fixture.index.toString().padStart(3, '0');
    const latitude = -23.55 + fixture.index * 0.0001;
    const longitude = -46.63 + fixture.index * 0.0001;
    await prisma.station.upsert({
      where: { id: fixture.stationId },
      update: {
        deletedAt: null,
        latitude,
        longitude,
        status: StationStatus.AVAILABLE,
      },
      create: {
        address: `Fixture local ${suffix}`,
        city: 'Sao Paulo',
        country: 'BR',
        id: fixture.stationId,
        latitude,
        longitude,
        name: `Solis OCPP Load ${suffix}`,
        operatorId,
        state: 'SP',
        status: StationStatus.AVAILABLE,
        tenantId,
      },
    });
    await prisma.$executeRaw(Prisma.sql`
      UPDATE stations
      SET location = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
      WHERE id = ${fixture.stationId}::uuid
    `);
    await prisma.chargePoint.upsert({
      where: { id: fixture.chargePointId },
      update: {
        deletedAt: null,
        ocppAuthSecretHash: secretHash,
        ocppEnabled: true,
        ocppIdentity: fixture.identity,
        protocol: ChargerProtocol.OCPP16,
        status: StationStatus.AVAILABLE,
      },
      create: {
        externalCode: `CP-SOLIS-LOAD-${suffix}`,
        id: fixture.chargePointId,
        ocppAuthSecretHash: secretHash,
        ocppEnabled: true,
        ocppIdentity: fixture.identity,
        protocol: ChargerProtocol.OCPP16,
        stationId: fixture.stationId,
        status: StationStatus.AVAILABLE,
      },
    });
    await prisma.evse.upsert({
      where: { id: fixture.evseId },
      update: { deletedAt: null, status: ConnectorStatus.AVAILABLE },
      create: {
        chargePointId: fixture.chargePointId,
        id: fixture.evseId,
        status: ConnectorStatus.AVAILABLE,
        uid: `EVSE-SOLIS-LOAD-${suffix}`,
      },
    });
    await prisma.connector.upsert({
      where: { id: fixture.connectorId },
      update: { deletedAt: null, status: ConnectorStatus.AVAILABLE },
      create: {
        code: `SOLIS-LOAD-${suffix}-A`,
        currentType: CurrentType.DC,
        evseId: fixture.evseId,
        id: fixture.connectorId,
        maximumPowerKw: 60,
        number: 1,
        plugType: PlugType.CCS2,
        status: ConnectorStatus.AVAILABLE,
      },
    });
  }
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        count: fixtures.length,
        identities: fixtures.map((fixture) => fixture.identity),
        resources: fixtures,
      },
      null,
      2,
    ),
    { encoding: 'utf8', mode: 0o600 },
  );
  console.info(`Prepared ${fixtures.length} isolated OCPP load fixtures.`);
}

async function cleanup(): Promise<void> {
  const fixtures = records(countFromEnvironment());
  await prisma.station.deleteMany({
    where: { id: { in: fixtures.map((fixture) => fixture.stationId) } },
  });
  rmSync(manifestPath, { force: true });
  console.info(`Removed ${fixtures.length} isolated OCPP load fixtures.`);
}

async function main(): Promise<void> {
  assertLocalDatabase();
  const command = process.argv[2];
  if (command === 'prepare') await prepare();
  else if (command === 'cleanup') await cleanup();
  else throw new Error('Use prepare or cleanup.');
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'OCPP load fixture failure.');
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
