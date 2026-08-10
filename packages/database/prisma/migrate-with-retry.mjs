import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

const maxAttempts = boundedInteger(process.env.MIGRATION_MAX_ATTEMPTS, 5, 1, 20);
const retryDelayMs = boundedInteger(process.env.MIGRATION_RETRY_DELAY_MS, 2_000, 100, 30_000);
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

function migrate() {
  return new Promise((resolve, reject) => {
    const child = spawn(pnpm, ['exec', 'prisma', 'migrate', 'deploy'], {
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code: code ?? 1, signal }));
  });
}

for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  const result = await migrate();
  if (result.code === 0) process.exit(0);
  if (attempt === maxAttempts) {
    console.error(
      JSON.stringify({
        attempt,
        event: 'database.migration.failed',
        exitCode: result.code,
        signal: result.signal ?? undefined,
      }),
    );
    process.exit(result.code);
  }
  console.warn(
    JSON.stringify({
      attempt,
      event: 'database.migration.retry',
      exitCode: result.code,
      retryDelayMs,
    }),
  );
  await delay(retryDelayMs);
}
