# Architecture decision records

Os ADRs registram decisões que alteram contratos, persistência ou fronteiras
arquiteturais da Solis.

- [ADR-006 — Mobile Material 3 design system](adr-006-mobile-material3-design-system.md)
- [ADR-007 — Mobile map, location and discovery](adr-007-mobile-map-location-discovery.md)
- [ADR-010 — Solar Soluções brand system](adr-010-solar-solucoes-brand-system.md)
- [ADR-011 — Portal administrativo e operações de estações](adr-011-admin-operations-portal.md)
- [ADR-012 — Distributed runtime coordination](adr-012-distributed-runtime-coordination.md)
- [ADR-013 — Production-readiness foundation](adr-013-production-readiness.md)
- [ADR-014 — Transactional Outbox worker and EventBus](adr-014-outbox-worker-event-bus.md)
- [ADR-015 — Distributed OCPP ownership](adr-015-distributed-ocpp-ownership.md)
- [ADR-016 — Reservations, notifications and customer support](adr-016-reservations-notifications-support.md)
- [ADR-017 — Deterministic smart features and restricted assistant](adr-017-deterministic-smart-features.md)
- [ADR-018 — Enterprise multitenancy and public-platform foundation](adr-018-enterprise-multitenancy-public-platform.md)
- [ADR-019 — Tenant white label, feature flags and quotas](adr-019-tenant-white-label-features-quotas.md)
- [ADR-020 — M2M Service Accounts](adr-020-m2m-service-accounts.md)
- [ADR-021 — Public API, external webhooks and TypeScript SDK](adr-021-public-api-webhooks-sdk.md)
- [ADR-008 — Profile and smart garage](adr-008-profile-and-smart-garage.md)
- [ADR-009 — Dashboard and charging history](adr-009-dashboard-and-charging-history.md)
- [OCPP 1.6 adapter](ocpp-16-adapter.md)

## Convenções

- Um ADR aceito não é reescrito para esconder decisões anteriores.
- Mudanças incompatíveis exigem um novo ADR.
- Valores derivados precisam indicar sua fonte e confiabilidade.
- Decisões de segurança registram explicitamente isolamento de tenant e usuário.
