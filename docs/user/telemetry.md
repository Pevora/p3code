# Product usage data and diagnostics

P3 Code does not collect product usage data, crash reports, or connection traces. Your prompts and code go only from your machine to the providers you use.

## What still uses the network

- **Updates**: The desktop app, servers, and the `p3 update` command check the releases of [Pevora/p3code](https://github.com/Pevora/p3code/releases) on GitHub.
- **Providers and source control**: P3 Code contacts the agents, forges, and package registries you set up.

`T3CODE_TELEMETRY_ENABLED`, `DO_NOT_TRACK`, and the managed policy's `telemetry` setting still work, but there are no usage events for them to stop.

## Export diagnostics to your own OpenTelemetry receiver

Open **Settings → Maintenance → Diagnostics** (per environment) and enter OTLP HTTP endpoints (e.g. `http://localhost:4318/v1/traces`), save, and restart the server. Use **Test** to verify connectivity.

`T3CODE_OTLP_*_URL` and standard `OTEL_EXPORTER_OTLP_*` env vars override saved settings (use `T3CODE_OTLP_HEADERS` / `T3CODE_OTLP_PROTOCOL=http/protobuf` or the standard `OTEL_EXPORTER_OTLP_*` equivalents for auth and protobuf). Saved endpoints are sent without headers (neither `T3CODE_OTLP_HEADERS` nor `OTEL_EXPORTER_OTLP_*HEADERS`). For a collector that needs auth headers, set its endpoint with `T3CODE_OTLP_*_URL` plus `T3CODE_OTLP_HEADERS`, or with `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_<SIGNAL>_ENDPOINT` plus the matching `OTEL_EXPORTER_OTLP_[<SIGNAL>_]HEADERS`.
