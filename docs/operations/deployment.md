# Deployment and promotion

Solis separates verification, artifact creation and environment promotion. The repository does not contain credentials or an automatic production deployment.

## Pipelines

- Pull requests run lint, typecheck, database integration tests with coverage, build, Playwright, domain E2Es, migration compatibility, dependency/license policy, secret scan, image scan and SBOM generation.
- A push to `main` builds commit-addressed images, publishes them to GHCR and emits a release manifest containing registry digests and the database schema version. This creates a candidate; it does not deploy it.
- Staging promotion is a manual `Release candidate` workflow dispatch using a full commit SHA. The `staging` GitHub Environment should restrict secrets and deployment branches.
- Production promotion is a separate manual dispatch using the already-built SHA. The `production` GitHub Environment must require reviewers and restrict deployment to `main`. The workflow verifies artifacts and migrations but intentionally stops before provider-specific deployment.

Repository administrators must configure GitHub Environment protection rules; YAML cannot enforce required reviewers by itself. Until a real target and those rules exist, promotion evidence is a template rather than proof of a production deployment.

## Immutable release identity

Every image is tagged with the full commit and promoted by registry digest. OCI labels contain commit, version and build time. `GET /version` provides the application identity without exposing configuration or secrets. The release manifest is uploaded as a CI artifact and records `deployPerformed: false` unless an authorized environment integration performs the deployment.

Do not rebuild a commit during promotion. Pull and verify the existing digest. Never promote `latest`, a branch tag or an image whose revision label differs from the requested commit.

## Staging checklist

1. Verify CI and security workflows for the candidate SHA.
2. Validate backup freshness and migration compatibility.
3. Promote exact digests to staging using an environment-specific deployment integration.
4. Run migrations once, then deploy API and worker replicas.
5. Validate live/ready/version, metrics, traces and dashboards.
6. Run charging, OCPP, payments, admin, operations and resilience smoke flows.
7. Record image digests, schema version, test evidence and rollback decision.

## Production checklist

1. Confirm an approved change window, incident owner and rollback owner.
2. Confirm the same candidate passed staging; do not rebuild it.
3. Obtain manual production-environment approval.
4. Create or validate the required pre-deploy backup.
5. Run the single migration job and check migration status.
6. Use canary or rolling replacement while watching SLO burn, error rate, Outbox age and OCPP ownership.
7. Stop promotion on readiness failure or invariant violation.
8. Record the final digests and evidence.

## Rollback boundary

Roll back application replicas to the prior digest only when migration compatibility permits. Prefer roll-forward for schema defects. Do not restore a database merely to reverse application code. See the deployment rollback runbook for decision and validation steps.
