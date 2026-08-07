import * as keys from './query-keys';

describe('administrative query keys', () => {
  it('partitions every cache by tenant and resource', () => {
    expect(keys.adminDashboardKeys.all('tenant')).toEqual(['admin', 'tenant', 'dashboard']);
    expect(keys.adminStationKeys.all('tenant', 'central')).toContain('stations');
    expect(keys.adminTariffKeys.all('tenant', 'PUBLISHED')).toContain('tariffs');
    expect(keys.adminSessionKeys.all('tenant', 'CHARGING')).toContain('sessions');
    expect(keys.adminCommandKeys.all('tenant')).toContain('commands');
    expect(keys.adminDriverKeys.all('tenant', 'maria')).toContain('drivers');
    expect(keys.adminPaymentKeys.all('tenant')).toContain('payments');
    expect(keys.adminReconciliationKeys.all('tenant')).toContain('reconciliation');
    expect(keys.adminOperatorKeys.all('tenant')).toContain('operators');
    expect(keys.adminAuditKeys.all('tenant')).toContain('audit');
    expect(keys.adminReportKeys.all('tenant')).toContain('reports');
    expect(keys.adminOperationsKeys.all('tenant')).toContain('operations');
  });
});
