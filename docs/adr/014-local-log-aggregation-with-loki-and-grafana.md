# DEC-014: Local log aggregation with Loki and Grafana

**Status:** Accepted

## Context

The API writes structured JSON logs (pino) to stdout with a correlation ID per request. Docker keeps those logs only for the life of the container, and `docker compose logs` is hard to search. Reviewers and developers need to find every log line for one failed booking by its correlation ID, and see error rates over time, without adding anything to the application itself.

## Options Considered

| Option | Assessment |
|---|---|
| `docker compose logs` only | Nothing to add, but logs disappear with the container and cannot be filtered by level or correlation ID. |
| Dozzle (live log viewer) | Very light UI, but only shows what Docker still holds, so no persistence and no queries. |
| ELK / OpenSearch | Powerful full-text search, but heavy (JVM, gigabytes of RAM) for a local demo. |
| **Loki + Grafana Alloy + Grafana** | Lightweight, indexes labels only, persistent volume, LogQL queries, and Grafana can also show the Jaeger traces already in the stack. |

## Decision

Add Loki, Grafana Alloy and Grafana to the existing optional Docker Compose profile `observability` (with Jaeger), started by `make start-obs`.

- The application is unchanged: it keeps logging JSON to stdout (12-factor).
- Alloy discovers Compose containers through the Docker socket and ships their output to Loki. It labels lines by `service` and `container`, and maps pino's numeric level to a `level` label (`info`, `warn`, `error` …).
- Correlation IDs are **not** labels (high cardinality). They are found with a line filter, e.g. `{service="api"} |= "<correlation-id>"`.
- Logs persist in the `lokidata` volume until `make clear`.
- Grafana runs on port 3001 with anonymous admin access and provisioned datasources (Loki, Jaeger) and a "Keyloop API logs" dashboard. This is **local-only** convenience.

## Consequences

- One command gives searchable, persistent logs and a UI. The default `make start` stays lean (API, PostgreSQL, Redis).
- Alloy needs read access to the Docker socket, which is acceptable for local development only.
- In production, the same stdout logs would go to the platform's log pipeline (e.g. a managed Loki, CloudWatch or Datadog). Anonymous Grafana access must not be reused.
- Alloy starts after the API and Grafana. In testing, containers created in the same instant as Alloy were not tailed until Alloy restarted; containers recreated later are picked up.
