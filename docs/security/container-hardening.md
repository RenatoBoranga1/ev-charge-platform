# Container hardening

The local stack models the minimum runtime controls expected in staging and production without claiming to replace a managed platform policy.

## Image policy

- Third-party base and service images are pinned by digest. Tag updates require an explicit digest review.
- Backend and simulator use multi-stage builds. Compilation tools and pnpm are absent from their runtime stage.
- The isolated backend deployment contains production dependencies plus the generated Prisma client. The Prisma CLI remains in the one-shot migration image only.
- OCI labels expose source, version, build timestamp and revision. Release automation must provide the build arguments.
- The Docker build context excludes Git metadata, local backup artifacts, logs and environment files.

## Runtime policy

Every long-running Compose service uses an explicit non-root UID, drops all Linux capabilities, enables `no-new-privileges`, limits process count, uses an init process and mounts the root filesystem read-only. Writable paths are restricted to named data volumes and bounded `tmpfs` mounts.

PostgreSQL and Redis run as UID 999. Mailpit and Node services run as UID 1000. Nginx runs as UID 101. The one-shot database initializer runs as UID 1000 and exits after migration and idempotent seed completion.

The backend never applies migrations on startup. `database-init` must complete successfully before backend and worker start, preventing every replica from racing schema changes or demo seed operations. The Outbox worker is a separate process and registers under the `solis-outbox-worker` service identity.

## Verification

Run:

```sh
pnpm test:operations
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
docker inspect <container> --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.CapDrop}} {{json .HostConfig.SecurityOpt}}'
```

Validate a clean named volume at least once before release. A successful local run must show `database-init` as `Exited (0)` and all long-running services as healthy. Runtime inspection must show the configured non-root UID, `ReadonlyRootfs=true`, `CapDrop=["ALL"]` and `no-new-privileges:true`.

## Limitations

- Compose secrets are development-only examples. Deployed environments must inject secrets through the configured secret provider and must not reuse these values.
- Digest pinning prevents silent drift but does not prove an image is vulnerability-free. CI vulnerability scanning, SBOM generation and a documented remediation SLA are separate release gates.
- A read-only filesystem does not replace network policy, seccomp/AppArmor or an orchestrator admission policy; those remain deployment-environment responsibilities.
