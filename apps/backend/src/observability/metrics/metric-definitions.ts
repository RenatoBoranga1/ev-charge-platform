export interface MetricDefinition {
  help: string;
  labels: readonly string[];
  type: 'counter' | 'gauge' | 'histogram';
}

const counter = (help: string, labels: readonly string[] = []): MetricDefinition => ({
  help,
  labels,
  type: 'counter',
});
const gauge = (help: string, labels: readonly string[] = []): MetricDefinition => ({
  help,
  labels,
  type: 'gauge',
});
const histogram = (help: string, labels: readonly string[] = []): MetricDefinition => ({
  help,
  labels,
  type: 'histogram',
});

export const metricDefinitions = {
  admin_authorization_denied_total: counter('Administrative authorization denials.'),
  admin_commands_total: counter('Administrative commands.', ['command', 'result']),
  admin_logins_total: counter('Administrative login attempts.', ['result']),
  admin_outbox_actions_total: counter('Administrative Outbox actions.', ['action', 'result']),
  admin_refunds_total: counter('Administrative refunds.', ['result']),
  admin_report_exports_total: counter('Administrative report exports.', ['result']),
  charging_authorization_failures_total: counter('Charging authorization failures.'),
  charging_sessions_active: gauge('Currently active charging sessions.'),
  charging_sessions_completed_total: counter('Completed charging sessions.'),
  charging_sessions_failed_total: counter('Failed charging sessions.', ['reason']),
  charging_sessions_started_total: counter('Started charging sessions.'),
  charging_settlement_failures_total: counter('Charging settlement failures.'),
  database_pool_active: gauge('Active PostgreSQL pool connections.'),
  database_pool_waiting: gauge('PostgreSQL operations waiting for a connection.'),
  database_query_duration_seconds: histogram('PostgreSQL operation duration.', ['operation', 'result']),
  distributed_lock_acquisitions_total: counter('Distributed job lock acquisition outcomes.', ['job', 'result']),
  distributed_lock_releases_total: counter('Distributed job lock release outcomes.', ['job', 'result']),
  distributed_lock_renewals_total: counter('Distributed job lock renewal outcomes.', ['job', 'result']),
  event_consumer_acknowledged_total: counter('Redis Stream entries acknowledged by consumers.', ['consumer', 'result']),
  event_consumer_failures_total: counter('Redis Stream consumer processing failures.', ['consumer']),
  event_consumer_pending_claimed: gauge('Abandoned Redis Stream entries claimed in the last poll.', ['consumer']),
  event_consumer_processed_total: counter('Idempotent event processing attempts.', ['consumer', 'result']),
  event_loop_lag_seconds: gauge('Node.js event-loop delay mean in seconds.'),
  http_errors_total: counter('HTTP responses with error status.', ['method', 'route', 'status_class']),
  http_request_duration_seconds: histogram('HTTP request duration.', ['method', 'route', 'status_class']),
  http_requests_total: counter('HTTP requests completed.', ['method', 'route', 'status_class']),
  instance_registry_errors_total: counter('Instance registry operation failures.', ['operation']),
  instance_registry_heartbeat: gauge('Current instance registry heartbeat state.', ['service', 'status']),
  ocpp_command_duration_seconds: histogram('OCPP remote command duration.', ['action', 'result']),
  ocpp_command_failures_total: counter('OCPP remote command failures.', ['action']),
  ocpp_commands_total: counter('OCPP remote commands.', ['action', 'result']),
  ocpp_connected_charge_points: gauge('Currently connected OCPP charge points.'),
  ocpp_connections_total: counter('OCPP charge point connections.'),
  ocpp_disconnections_total: counter('OCPP charge point disconnections.'),
  ocpp_distributed_command_errors_total: counter('Distributed OCPP command routing failures.', ['operation']),
  ocpp_distributed_commands_total: counter('Distributed OCPP command outcomes.', ['action', 'result']),
  ocpp_duplicate_connections_total: counter('OCPP duplicate connections.', ['policy']),
  ocpp_invalid_messages_total: counter('Rejected or invalid OCPP messages.'),
  ocpp_messages_total: counter('Processed OCPP messages.', ['action', 'result']),
  ocpp_ownership_acquisitions_total: counter('Charge point ownership acquisition outcomes.', ['result']),
  ocpp_ownership_errors_total: counter('Charge point ownership registry failures.', ['operation']),
  ocpp_ownership_renewals_total: counter('Charge point ownership lease renewals.'),
  outbox_dlq_events: gauge('Outbox events currently in the dead-letter queue.'),
  outbox_events_failed_total: counter('Outbox publication attempts that failed.'),
  outbox_events_pending: gauge('Outbox events pending publication.'),
  outbox_events_published_total: counter('Outbox events published.'),
  outbox_oldest_pending_age_seconds: gauge('Age of the oldest pending Outbox event in seconds.'),
  outbox_processing_duration_seconds: histogram('Outbox event processing duration.', ['result']),
  payment_failures_total: counter('Payment failures.', ['operation']),
  payment_intents_total: counter('Payment intents.', ['result']),
  payment_reconciliation_mismatches: gauge('Open payment reconciliation mismatches.'),
  payment_webhook_duplicates_total: counter('Duplicate payment webhooks.'),
  process_uptime_seconds: gauge('Backend process uptime in seconds.'),
  redis_errors_total: counter('Redis operation failures.', ['operation']),
  redis_latency_seconds: histogram('Redis operation latency.', ['operation', 'result']),
  redis_operations_total: counter('Redis operations.', ['operation', 'result']),
  realtime_event_errors_total: counter('Distributed realtime event failures.', ['operation']),
  realtime_events_total: counter('Distributed realtime event outcomes.', ['event', 'result']),
  rate_limit_decisions_total: counter('Distributed rate limit decisions.', ['scope', 'result']),
  refunds_total: counter('Refund attempts.', ['result']),
  wallet_reservation_failures_total: counter('Wallet reservation failures.', ['reason']),
} as const satisfies Record<string, MetricDefinition>;

export type MetricName = keyof typeof metricDefinitions;
