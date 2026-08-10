import { constants, createReadStream, type ReadStream } from 'node:fs';
import { access, appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

import { Injectable } from '@nestjs/common';

import { environment } from '../config/environment';

export abstract class ReportStorage {
  abstract append(reference: string, content: string): Promise<void>;
  abstract create(reference: string, content: string): Promise<void>;
  abstract health(): Promise<void>;
  abstract open(reference: string): ReadStream;
  abstract remove(reference: string): Promise<void>;
}

@Injectable()
export class FileReportStorage extends ReportStorage {
  private readonly root = resolve(environment.reportDirectory);

  async append(reference: string, content: string): Promise<void> {
    await appendFile(this.path(reference), content, { encoding: 'utf8' });
  }

  async create(reference: string, content: string): Promise<void> {
    await mkdir(this.root, { recursive: true });
    await writeFile(this.path(reference), content, { encoding: 'utf8', flag: 'wx' });
  }

  async health(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    await access(this.root, constants.R_OK | constants.W_OK);
  }

  open(reference: string): ReadStream {
    return createReadStream(this.path(reference));
  }

  async remove(reference: string): Promise<void> {
    await rm(this.path(reference), { force: true });
  }

  private path(reference: string): string {
    if (!/^[0-9a-f-]{36}\.csv$/.test(reference) || basename(reference) !== reference) {
      throw new Error('Invalid report file reference.');
    }
    const candidate = resolve(this.root, reference);
    if (!candidate.startsWith(`${this.root}\\`) && !candidate.startsWith(`${this.root}/`)) {
      throw new Error('Report file reference escaped storage root.');
    }
    return candidate;
  }
}
