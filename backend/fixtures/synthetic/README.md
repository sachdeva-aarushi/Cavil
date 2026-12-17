# Synthetic Northstar Deploy demo data

**Every record in these files is synthetic.** Northstar Deploy is a fictional B2B SaaS company used only for the CAVIL incident-remediation demo. The names, account IDs, tickets, requests, metrics, and outcomes do not represent real customers or production measurements.

| Fixture | Dataset type | Rows (excluding header) | Notes |
| --- | --- | ---: | --- |
| `northstar_synthetic_feature_requests.csv` | `feature_requests` | 12 | Synthetic feature requests and account/segment context. |
| `northstar_synthetic_support_tickets.csv` | `support_tickets` | 10 | Synthetic incident and support-ticket records, including risk signals. |
| `northstar_synthetic_usage_aggregates.csv` | `usage_aggregates` | 8 | Synthetic aggregate metrics with illustrative denominators and definitions. |

Use the normal CSV preview/upload endpoint or the synthetic-demo endpoint; do not hard-code rows into UI components. Uploads should set `is_synthetic=true`. The application displays synthetic labels and limitations through the same persistence and retrieval paths used for other inputs.

**Do not describe any synthetic metric as a benchmark, observed customer result, or validated effect.** The usage values exist to exercise parsing, evidence provenance, metric-conflict checks, and experiment-baseline review.
