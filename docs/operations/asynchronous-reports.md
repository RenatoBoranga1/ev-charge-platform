# Asynchronous administrative reports

Administrative exports use `ReportExportJob`; the legacy synchronous CSV remains temporarily for
compatibility and must not be used for large data sets. New clients use
`/v1/admin/operations/report-jobs`.

## Lifecycle

`QUEUED → PROCESSING → COMPLETED` is the normal path. An operator may move a queued or processing
job to `CANCELLED`. Failures become `FAILED`; completed files become `EXPIRED` after the configured
TTL. A processing job whose worker heartbeat is stale is safely requeued after its partial file is
removed.

The scheduler uses a distributed lock and optimistic state updates. PostgreSQL stores tenant,
requester, filters, format, progress, row count and lifecycle timestamps. The API never returns the
internal file reference. Creation, cancellation and download are audited.

## Storage and limits

`ReportStorage` is the application port. `FileReportStorage` writes under `REPORT_DIRECTORY`, which
is ignored by Git and mounted as a persistent writable Compose volume. It accepts only UUID CSV
references and prevents traversal. Rows are queried and appended in
`REPORT_EXPORT_BATCH_SIZE` batches up to `REPORT_EXPORT_MAX_ROWS`; the complete result is never held
in memory.

This filesystem adapter is a local/homologation implementation. Multiple production replicas need
a shared object-store adapter with server-side encryption, retention, availability and access-log
policies. Do not mount a node-local directory and assume cross-instance downloads will work.

## Configuration

- `REPORT_EXPORT_ENABLED`
- `REPORT_EXPORT_INTERVAL_MS`
- `REPORT_EXPORT_BATCH_SIZE` (maximum 5,000)
- `REPORT_EXPORT_MAX_ROWS` (maximum 1,000,000)
- `REPORT_EXPORT_TTL_HOURS`
- `REPORT_EXPORT_STALE_AFTER_MS`
- `REPORT_DIRECTORY`

The operations E2E creates a job, waits for completion and downloads the authorized CSV. Database
tests validate persistence and progress constraints; unit tests cover storage, tenant scoping,
optimistic cancellation and worker lifecycle.
