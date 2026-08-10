import { MODULE_METADATA } from '@nestjs/common/constants';

import { HealthModule } from '../src/health/health.module';
import { ReportExportModule } from '../src/report-exports/report-export.module';
import { ReportStorage } from '../src/report-exports/report-storage';

describe('HealthModule dependency graph', () => {
  it('imports the report module that exports the storage health dependency', () => {
    const healthImports: unknown = Reflect.getMetadata(MODULE_METADATA.IMPORTS, HealthModule);
    const reportExports: unknown = Reflect.getMetadata(MODULE_METADATA.EXPORTS, ReportExportModule);

    expect(Array.isArray(healthImports)).toBe(true);
    expect(Array.isArray(reportExports)).toBe(true);
    expect(healthImports).toContain(ReportExportModule);
    expect(reportExports).toContain(ReportStorage);
  });
});
