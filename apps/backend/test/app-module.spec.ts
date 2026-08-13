import { MODULE_METADATA } from '@nestjs/common/constants';

import { HealthModule } from '../src/health/health.module';
import { AuthModule } from '../src/auth/auth.module';
import { PublicApiModule } from '../src/public-api/public-api.module';
import { ReportExportModule } from '../src/report-exports/report-export.module';
import { ReportStorage } from '../src/report-exports/report-storage';
import { TenancyModule } from '../src/tenancy/tenancy.module';
import { WebhooksModule } from '../src/webhooks/webhooks.module';

describe('HealthModule dependency graph', () => {
  it('imports the report module that exports the storage health dependency', () => {
    const healthImports: unknown = Reflect.getMetadata(MODULE_METADATA.IMPORTS, HealthModule);
    const reportExports: unknown = Reflect.getMetadata(MODULE_METADATA.EXPORTS, ReportExportModule);

    expect(Array.isArray(healthImports)).toBe(true);
    expect(Array.isArray(reportExports)).toBe(true);
    expect(healthImports).toContain(ReportExportModule);
    expect(reportExports).toContain(ReportStorage);
  });

  it('imports the authentication and tenancy dependencies at adapter boundaries', () => {
    const publicApiImports: unknown = Reflect.getMetadata(
      MODULE_METADATA.IMPORTS,
      PublicApiModule,
    );
    const webhookImports: unknown = Reflect.getMetadata(
      MODULE_METADATA.IMPORTS,
      WebhooksModule,
    );

    expect(publicApiImports).toEqual(expect.arrayContaining([AuthModule]));
    expect(webhookImports).toEqual(expect.arrayContaining([TenancyModule]));
  });
});
