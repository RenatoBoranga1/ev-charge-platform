import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { environment } from '../src/config/environment';
import { FileReportStorage } from '../src/report-exports/report-storage';

describe('FileReportStorage', () => {
  const originalDirectory = environment.reportDirectory;
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'solis-reports-'));
    environment.reportDirectory = directory;
  });

  afterEach(async () => {
    environment.reportDirectory = originalDirectory;
    await rm(directory, { force: true, recursive: true });
  });

  it('creates and appends a bounded report without buffering the full file', async () => {
    const storage = new FileReportStorage();
    const reference = '11111111-1111-4111-8111-111111111111.csv';
    await storage.health();
    await storage.create(reference, 'header\n');
    await storage.append(reference, 'row\n');
    expect(await readFile(join(directory, reference), 'utf8')).toBe('header\nrow\n');
    const stream = storage.open(reference);
    expect(stream.path).toBe(join(directory, reference));
    stream.destroy();
    await storage.remove(reference);
    await expect(readFile(join(directory, reference))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects traversal and non-report references', async () => {
    const storage = new FileReportStorage();
    await expect(storage.create('../secret.csv', 'no')).rejects.toThrow(
      'Invalid report file reference',
    );
  });
});
