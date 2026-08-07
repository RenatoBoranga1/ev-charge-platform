# Service-level objectives

These are initial engineering objectives for staging and future production planning. They are not commercial commitments and must be recalibrated with measured traffic. Evaluation uses rolling 30-day windows unless stated otherwise.

| User journey / subsystem     | SLI                                                                          | Initial objective               |
| ---------------------------- | ---------------------------------------------------------------------------- | ------------------------------- |
| Public API availability      | Successful non-domain-error requests divided by valid requests               | 99.9%                           |
| API latency                  | Valid requests completed below the route threshold                           | 95% below 500 ms; 99% below 2 s |
| Charging start               | Authorized start requests reaching `CHARGING` without infrastructure failure | 99.5%                           |
| Charging stop and settlement | Stop requests completed exactly once within 60 s                             | 99.9%                           |
| OCPP remote commands         | Commands acknowledged before configured timeout                              | 99.0%                           |
| Outbox delivery              | Events published within 60 s without DLQ                                     | 99.9%                           |
| Payment idempotency          | Repeated requests/webhooks producing one financial effect                    | 100%                            |
| Admin read availability      | Authorized dashboard/read requests succeeding                                | 99.5%                           |

Domain rejections such as invalid credentials, insufficient balance, offline connectors and forbidden access are not availability failures when the response is correct. Timeouts, unhandled 5xx responses, lost events, duplicate financial effects and commands routed to the wrong charge point are failures.

## Error-budget policy

At 99.9% availability the 30-day error budget is approximately 43 minutes. A fast-burn alert should page when projected consumption is at least 14.4 times the budget over one hour; a slow-burn alert should create urgent work at 6 times over six hours. The local alert rules use simpler absolute signals until recording rules have enough production traffic for multi-window burn calculations.

Pause feature promotion when more than 50% of a monthly budget is consumed, any payment-idempotency violation occurs, the Outbox DLQ is non-empty without active response, or evidence suggests OCPP split-brain. Security and tenant-isolation incidents override error-budget allowances.

## Evidence and review

Prometheus supplies numeric SLIs; structured logs and traces explain individual failures. Dashboards must show target, current result, remaining budget and deployment annotations before these objectives are used operationally. Review objectives monthly and after material traffic or architecture changes. Never infer success from absent metrics: missing scrapes are an observability incident.
