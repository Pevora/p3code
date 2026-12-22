# Product analytics

P3 Code sends no product analytics. T3 Code's server delivered events to a T3-hosted ingest;
[`AnalyticsService`](../../apps/server/src/telemetry/AnalyticsService.ts) is now a no-op layer.

- **The call sites stay.** They keep merges from upstream small. Do not read a `record` call as
  proof that something is collected, and do not wait on `record`: it always returns `false`.
- **Do not point the service at a new endpoint without a decision to collect.** The Welcome page,
  privacy row, and [user docs](../user/telemetry.md) tell users nothing is collected, and the opt-out
  notice was removed with the sender.
- **Identity never comes from a provider.** If collection returns, never derive an id from a user's
  OpenAI, Claude, or other provider account, even hashed, and never attach prompts, file paths,
  credentials, or user-chosen names.
- **Agent feedback is off** and its setting is hidden, because its reports used the same delivery.
