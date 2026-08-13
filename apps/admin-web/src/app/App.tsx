import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { AdminAuthProvider } from '../auth/AdminAuthProvider';
import { TenantBrandingProvider } from '../branding/TenantBrandingProvider';
import { LoginPage } from '../auth/LoginPage';
import { ProtectedRoute } from '../auth/ProtectedRoute';
import { AuditPage } from '../features/audit/AuditPage';
import { CommandsPage } from '../features/commands/CommandsPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { DriversPage } from '../features/drivers/DriversPage';
import { CompanyConfigurationPage } from '../features/company/CompanyConfigurationPage';
import { ServiceAccountsPage } from '../features/integrations/ServiceAccountsPage';
import { OperatorsPage } from '../features/operators/OperatorsPage';
import { OperationsPage } from '../features/operations/OperationsPage';
import { SmartInsightsPage } from '../features/smart/SmartInsightsPage';
import { NotificationDeliveriesPage } from '../features/notifications/NotificationDeliveriesPage';
import { ReservationsPage } from '../features/reservations/ReservationsPage';
import { SupportPage } from '../features/support/SupportPage';
import { PaymentsPage } from '../features/payments/PaymentsPage';
import { ReconciliationPage } from '../features/payments/ReconciliationPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { SessionDetailPage } from '../features/sessions/SessionDetailPage';
import { SessionsPage } from '../features/sessions/SessionsPage';
import { MapPage } from '../features/stations/MapPage';
import { StationDetailPage } from '../features/stations/StationDetailPage';
import { StationFormPage } from '../features/stations/StationFormPage';
import { StationsPage } from '../features/stations/StationsPage';
import { TariffFormPage } from '../features/tariffs/TariffFormPage';
import { TariffsPage } from '../features/tariffs/TariffsPage';
import { AdminShell } from '../layouts/AdminShell';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      retry: (failureCount, error) =>
        !(error instanceof Error && 'status' in error && error.status === 403) && failureCount < 2,
      staleTime: 15_000,
    },
  },
});

function ProtectedShell() {
  return (
    <ProtectedRoute>
      <AdminShell />
    </ProtectedRoute>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <TenantBrandingProvider>
          <AdminAuthProvider>
            <Routes>
            <Route element={<LoginPage />} path="/login" />
            <Route element={<ProtectedShell />} path="/admin">
              <Route index element={<DashboardPage />} />
              <Route element={<MapPage />} path="map" />
              <Route element={<StationsPage />} path="stations" />
              <Route
                element={
                  <ProtectedRoute permission="stations.create">
                    <StationFormPage />
                  </ProtectedRoute>
                }
                path="stations/new"
              />
              <Route element={<StationDetailPage />} path="stations/:stationId" />
              <Route element={<TariffsPage />} path="tariffs" />
              <Route
                element={
                  <ProtectedRoute permission="tariffs.create">
                    <TariffFormPage />
                  </ProtectedRoute>
                }
                path="tariffs/new"
              />
              <Route element={<SessionsPage />} path="sessions" />
              <Route element={<SessionDetailPage />} path="sessions/:sessionId" />
              <Route element={<CommandsPage />} path="commands" />
              <Route element={<ReservationsPage />} path="reservations" />
              <Route element={<NotificationDeliveriesPage />} path="notifications" />
              <Route element={<SupportPage />} path="support" />
              <Route element={<DriversPage />} path="drivers" />
              <Route
                element={
                  <ProtectedRoute permission="tenant_configuration.read">
                    <CompanyConfigurationPage />
                  </ProtectedRoute>
                }
                path="company"
              />
              <Route
                element={
                  <ProtectedRoute permission="service_accounts.read">
                    <ServiceAccountsPage />
                  </ProtectedRoute>
                }
                path="integrations"
              />
              <Route element={<PaymentsPage />} path="payments" />
              <Route
                element={
                  <ProtectedRoute permission="payments.reconcile">
                    <ReconciliationPage />
                  </ProtectedRoute>
                }
                path="reconciliation"
              />
              <Route element={<OperatorsPage />} path="operators" />
              <Route element={<ReportsPage />} path="reports" />
              <Route
                element={
                  <ProtectedRoute permission="operations.read">
                    <OperationsPage />
                  </ProtectedRoute>
                }
                path="operations"
              />
              <Route element={<AuditPage />} path="audit" />
              <Route
                element={
                  <ProtectedRoute permission="smart_features.read">
                    <SmartInsightsPage />
                  </ProtectedRoute>
                }
                path="smart-insights"
              />
            </Route>
            <Route element={<Navigate replace to="/admin" />} path="*" />
            </Routes>
          </AdminAuthProvider>
        </TenantBrandingProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
